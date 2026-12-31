/** Phone orders, real Postgres and a fake Razorpay: every payment ends in the kitchen or goes back, and nobody sees more than they may. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  process.env.NEXTAUTH_SECRET ??= 'fake-secret-for-tests';
  delete process.env.REDIS_URL;
  return {
    session: null as null | { user: { id: string; role: string } },
    sms: vi.fn(async (_: Record<string, unknown>) => ({ ok: true })),
    senders: { sms: false, whatsapp: false },
    publish: vi.fn(),
  };
});
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/realtime', () => ({ publish: h.publish }));
vi.mock('@/server/notifications', () => ({ notify: { sms: h.sms, whatsapp: h.sms, email: vi.fn(async () => ({ ok: true })) }, phoneOrderSenders: () => h.senders }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/push/staff-orders', () => ({ pushNewOrderToStaff: vi.fn(async () => undefined) }));
vi.mock('@/server/rider-push', () => ({ notifyRidersOfNewOrder: vi.fn(async () => undefined) }));
vi.mock('@/server/batch-dispatch', () => ({ maybeOfferAsBatch: vi.fn(async () => undefined) }));

import crypto from 'node:crypto';
import type { PhoneOrderRow } from '@/lib/phone-order';
import { sweepUnpaidOnlineOrders } from '@/server/jobs/unpaid-online-orders-sweep';
import { runRazorpaySweep } from '@/server/jobs/razorpay-sweep';
import { transitionOrder } from '@/server/orders';
import { reconcileRazorpayPayment } from '@/server/payments/reconcile';
import { saveRazorpayKeys } from '@/server/payments/razorpay-creds';
import { payNotMine, payOpened, payStart, payVerify, payView } from '@/server/phone-order-pay';
import {
  PhoneOrderBody, cancelPhoneOrder, createPhoneOrder, extendPhoneOrder, listPhoneOrders, lookupCaller, markPhoneOrderSent, phoneMenu, phoneOrderDetail,
  quotePhoneOrder, sendPhoneOrder, updatePhoneOrder, type Staff,
} from '@/server/phone-orders';
import { grantSignupBonus } from '@/server/signup-bonus';
import { POST as callerRoute } from '@/app/api/admin/phone-orders/caller/route';
import { POST as quoteRoute } from '@/app/api/admin/phone-orders/quote/route';
import { GET as listRoute, POST as createRoute } from '@/app/api/admin/phone-orders/route';
import { POST as cancelRoute } from '@/app/api/admin/phone-orders/[id]/cancel/route';
import { POST as extendRoute } from '@/app/api/admin/phone-orders/[id]/extend/route';
import { POST as sendRoute } from '@/app/api/admin/phone-orders/[id]/send/route';
import { POST as sentRoute } from '@/app/api/admin/phone-orders/[id]/sent/route';
import { GET as menuRoute } from '@/app/api/admin/phone-orders/menu/route';
import { GET as restaurantsRoute } from '@/app/api/admin/phone-orders/restaurants/route';
import { GET as detailRoute, PUT as updateRoute } from '@/app/api/admin/phone-orders/[id]/route';
import { GET as returnRoute } from '@/app/api/pay/return/route';
import { POST as viewRoute } from '@/app/api/pay/view/route';
import { prisma, uid } from './fixtures';
import { startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

type Shop = Staff & { branchId: string; dal: string; naan: string; keyId: string };
let rzp: FakeRazorpay;
let s: Shop;
let n = 0;
const newPhone = () => `9${String(Date.now()).slice(-6)}${String(++n).padStart(3, '0')}`;
const MIN = 60_000;

async function makeShop(): Promise<Shop> {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `po-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `po-${id}`, name: `Spice ${id}`, status: 'ACTIVE', ownerUserId: owner.id, members: { create: { userId: owner.id, role: 'ADMIN' } } } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `pob-${id}`, line1: 'x', city: 'Pune', postalCode: '411001', taxRatePct: 0, packagingFee: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0, latitude: 12.9, longitude: 77.6 } });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'Mains', slug: `m-${id}` } });
  const [dal, naan] = await Promise.all([['Dal', 300], ['Naan', 50]].map(([name, price]) =>
    prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name: String(name), slug: `${name}-${id}`, price: Number(price) } })));
  const keyId = `rzp_test_${id}`;
  rzp.addKey(keyId, 's');
  await saveRazorpayKeys(r.id, { keyId, keySecret: 's', webhookSecret: 'w' }, {});
  return { restaurantId: r.id, userId: owner.id, role: 'ADMIN', branchId: b.id, dal: dal!.id, naan: naan!.id, keyId };
}
const body = (o: Record<string, unknown> = {}, shop = s) =>
  PhoneOrderBody.parse({ phone: newPhone(), callerName: 'Asha Rao', branchId: shop.branchId, fulfillmentType: 'PICKUP', lines: [{ menuItemId: shop.dal, quantity: 1 }], clientRequestId: uid(), ...o });
const create = (o: Record<string, unknown> = {}, shop = s) => createPhoneOrder(shop, body(o, shop));
const tokenOf = (row: PhoneOrderRow) => new URL(row.link).searchParams.get('t')!;
const reason = (p: Promise<unknown>) => p.then(() => 'ok', (e: { reason?: string; message: string }) => e.reason ?? e.message);
const order = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { payments: true, refunds: true, statusEvents: true } });
const phoneOrder = (id: string) => prisma.phoneOrder.findUniqueOrThrow({ where: { id } });
const expireAt = (id: string, msAgo: number) => prisma.phoneOrder.update({ where: { id }, data: { expiresAt: new Date(Date.now() - msAgo) } });
/** The caller's bank says yes and Razorpay's window reports it, as in the browser. */
const pay = (t: string, providerOrderId: string) => {
  const p = rzp.pay(providerOrderId);
  const signature = crypto.createHmac('sha256', 's').update(`${providerOrderId}|${p.id}`).digest('hex');
  return { payment: p, done: payVerify(t, { providerOrderId, providerPaymentId: p.id, signature }) };
};
const back = (payId: string) => rzp.refundsOf(payId).reduce((sum, r) => sum + r.amount, 0);
const request = (b: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(b) }) as never;

beforeAll(async () => {
  rzp = await startFakeRazorpay();
  s = await makeShop();
});
beforeEach(() => {
  rzp.recover();
  h.session = null;
  h.senders = { sms: false, whatsapp: false };
  h.sms.mockReset().mockResolvedValue({ ok: true });
});
afterAll(async () => { await rzp.close(); await prisma.$disconnect(); });

describe('money', () => {
  it('paid in time: starts in the kitchen, once', async () => {
    const row = await create();
    expect([row.stage, row.total, (await order(row.orderId)).status]).toEqual(['NOT_SENT', 300, 'PAYMENT_PENDING']);
    const t = tokenOf(row);
    const session = await payStart(t);
    expect(session.prefill).toBeUndefined();
    expect(session.callbackUrl).toContain(`/api/pay/return?t=${t}`);
    const { payment, done } = pay(t, session.providerOrderId);
    expect(await done).toBe('PAID');
    const o = await order(row.orderId);
    expect([o.status, o.source, o.statusEvents.filter((e) => e.status === 'RECEIVED').length]).toEqual(['RECEIVED', 'PHONE', 1]);
    expect(back(payment.id)).toBe(0);
    expect(await payView(t)).toMatchObject({ state: 'PAID', tracking: { status: 'RECEIVED' } });
    expect(await reason(payStart(t))).toBe('closed');
  });

  it('paid twice: one kitchen order, the second payment goes back', async () => {
    const row = await create();
    const t = tokenOf(row);
    const { providerOrderId } = await payStart(t);
    const first = pay(t, providerOrderId);
    await first.done;
    const second = rzp.pay(providerOrderId);
    const p = await prisma.payment.findFirstOrThrow({ where: { orderId: row.orderId } });
    await reconcileRazorpayPayment(p.id, 'test');
    await runRazorpaySweep();
    expect([back(first.payment.id), back(second.id)]).toEqual([0, 30000]);
    expect((await order(row.orderId)).status).toBe('RECEIVED');
  });

  it('paid a little late: cooked when still possible, given back when not', async () => {
    for (const soldOut of [false, true]) {
      const row = await create();
      const t = tokenOf(row);
      const { providerOrderId } = await payStart(t);
      await expireAt(row.id, 5 * MIN);
      if (soldOut) await prisma.menuItem.update({ where: { id: s.dal }, data: { isAvailable: false } });
      const { payment, done } = pay(t, providerOrderId);
      const verified = await done;
      await prisma.menuItem.update({ where: { id: s.dal }, data: { isAvailable: true } });
      expect([verified, back(payment.id), (await order(row.orderId)).statusEvents.some((e) => e.status === 'RECEIVED')]).toEqual(soldOut ? ['REFUNDING', 30000, false] : ['PAID', 0, true]);
    }
  });

  it('paid more than 15 minutes late: given back, never cooked', async () => {
    const row = await create();
    const t = tokenOf(row);
    const { providerOrderId } = await payStart(t);
    await expireAt(row.id, 16 * MIN);
    const { payment, done } = pay(t, providerOrderId);
    expect(await done).toBe('REFUNDING');
    expect(back(payment.id)).toBe(30000);
    expect((await order(row.orderId)).statusEvents.some((e) => e.status === 'RECEIVED')).toBe(false);
    const view = await payView(t);
    expect(view.state).toBe('EXPIRED');
    expect(view.refund).not.toBeNull();
  });

  it('paid in time but settled after the end: still cooked', async () => {
    const row = await create();
    const { providerOrderId } = await payStart(tokenOf(row));
    const p = rzp.pay(providerOrderId);
    const mine = await prisma.payment.findFirstOrThrow({ where: { orderId: row.orderId } });
    await prisma.payment.update({ where: { id: mine.id }, data: { status: 'CAPTURED', gatewayPaymentId: p.id, providerData: { _capturedAt: new Date(Date.now() - 30 * MIN).toISOString() } } });
    await expireAt(row.id, 20 * MIN);
    await sweepUnpaidOnlineOrders(); // must not close it over the money
    await runRazorpaySweep();
    expect((await order(row.orderId)).status).toBe('RECEIVED');
    expect(back(p.id)).toBe(0);
  });

  it('staff cancel or change while the customer pays: one side wins, the money is never lost', async () => {
    for (const act of ['cancel', 'change'] as const) {
      const input = body();
      const row = await createPhoneOrder(s, input);
      const t = tokenOf(row);
      const { providerOrderId } = await payStart(t);
      const paying = pay(t, providerOrderId);
      await Promise.allSettled([
        paying.done,
        act === 'cancel' ? cancelPhoneOrder(s, row.id) : updatePhoneOrder(s, row.id, { ...input, clientRequestId: uid(), lines: [{ menuItemId: s.naan, quantity: 2 }] }),
      ]);
      await runRazorpaySweep();
      const cooked = (await order(row.orderId)).statusEvents.some((e) => e.status === 'RECEIVED');
      expect(back(paying.payment.id)).toBe(cooked ? 0 : 30000);
    }
  });

  it('Razorpay cannot be asked: staff may not cancel over a payment that may exist', async () => {
    const row = await create();
    await payStart(tokenOf(row));
    rzp.fail('GET /orders/:id/payments', '500', 10);
    expect(await reason(cancelPhoneOrder(s, row.id))).toBe('paying');
    expect((await order(row.orderId)).status).toBe('PAYMENT_PENDING');
  });

  it('changed order: the old payment window still open pays the old order, and that money goes back', async () => {
    const input = body();
    const row = await createPhoneOrder(s, input);
    const t = tokenOf(row);
    const old = await payStart(t);
    const changed = await updatePhoneOrder(s, row.id, { ...input, clientRequestId: uid(), lines: [{ menuItemId: s.naan, quantity: 2 }] });
    expect(changed).toMatchObject({ id: row.id, link: row.link, total: 100, stage: 'NOT_SENT' });
    expect(changed.orderId).not.toBe(row.orderId);
    const { payment, done } = pay(t, old.providerOrderId);
    expect(await done).toBe('REFUNDING');
    expect(back(payment.id)).toBe(30000);
    // The new order is still open, and is paid at its own price.
    const next = await payStart(t);
    expect(next.amount).toBe(100);
    expect(await pay(t, next.providerOrderId).done).toBe('PAID');
    expect((await order(changed.orderId)).status).toBe('RECEIVED');
  });

  it('two people change the same order at once: one change is kept', async () => {
    const input = body();
    const row = await createPhoneOrder(s, input);
    const change = (quantity: number) => updatePhoneOrder(s, row.id, { ...input, clientRequestId: uid(), lines: [{ menuItemId: s.naan, quantity }] });
    const out = await Promise.allSettled([change(2), change(3)]);
    expect(out.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const { customerId } = await order(row.orderId);
    expect(await prisma.order.count({ where: { customerId, status: 'PAYMENT_PENDING' } })).toBe(1);
  });

  it('sold out or paused after the link was sent: cannot start to pay, no charge', async () => {
    const row = await create();
    const t = tokenOf(row);
    await prisma.menuItem.update({ where: { id: s.dal }, data: { isAvailable: false } });
    expect([await reason(payStart(t)), (await payView(t)).state]).toEqual(['unavailable', 'UNAVAILABLE']);
    await prisma.menuItem.update({ where: { id: s.dal }, data: { isAvailable: true } });
    await prisma.branch.update({ where: { id: s.branchId }, data: { isActive: false } });
    expect([await reason(payStart(t)), (await payView(t)).state]).toEqual(['unavailable', 'UNAVAILABLE']);
    await prisma.branch.update({ where: { id: s.branchId }, data: { isActive: true } });
    expect((await payView(t)).state).toBe('OPEN');
    expect(await prisma.payment.count({ where: { orderId: row.orderId, providerRef: { not: null } } })).toBe(0);
  });

  it('never paid: closes by itself, without a "Payment failed" text and not before the 15 minutes', async () => {
    const [ended, waiting] = [await create(), await create()];
    await expireAt(ended.id, 16 * MIN);
    await expireAt(waiting.id, 5 * MIN);
    // Old enough for the normal unpaid-order job, which would text the customer.
    await prisma.order.updateMany({ where: { id: { in: [ended.orderId, waiting.orderId] } }, data: { placedAt: new Date(Date.now() - 60 * MIN), createdAt: new Date(Date.now() - 60 * MIN) } });
    await prisma.orderStatusEvent.updateMany({ where: { orderId: { in: [ended.orderId, waiting.orderId] } }, data: { createdAt: new Date(Date.now() - 60 * MIN) } });
    await sweepUnpaidOnlineOrders();
    expect([(await order(ended.orderId)).status, (await phoneOrder(ended.id)).closedReason]).toEqual(['CANCELLED_BY_ADMIN', 'EXPIRED']);
    expect([(await order(waiting.orderId)).status, (await phoneOrder(waiting.id)).closedReason]).toEqual(['PAYMENT_PENDING', null]);
    expect(h.sms).not.toHaveBeenCalled();
  });

  it('"Not my order": closed, hidden, and a payment that still arrives goes back', async () => {
    const row = await create();
    const t = tokenOf(row);
    const { providerOrderId } = await payStart(t);
    await payNotMine(t);
    await payNotMine(t);
    expect(await payView(t)).toMatchObject({ state: 'NOT_MINE', items: [], firstName: '', area: null, total: 0 });
    const { payment, done } = pay(t, providerOrderId);
    expect(await done).toBe('REFUNDING');
    expect(back(payment.id)).toBe(30000);
  });

  it('the restaurant’s own refund path still works on a paid phone order', async () => {
    const row = await create();
    const t = tokenOf(row);
    const { payment, done } = pay(t, (await payStart(t)).providerOrderId);
    await done;
    expect(await reason(cancelPhoneOrder(s, row.id))).toBe('paid');
    await transitionOrder(row.orderId, 'CANCELLED_BY_RESTAURANT');
    await prisma.order.update({ where: { id: row.orderId }, data: { cancelledAt: new Date(Date.now() - 5 * MIN) } });
    await runRazorpaySweep();
    expect(back(payment.id)).toBe(30000);
    expect((await payView(t)).pickupCode).toBeNull();
  });
});

describe('the link', () => {
  it('guessed, malformed and old links all get the same answer; the secret is not stored', async () => {
    const row = await create();
    const t = tokenOf(row);
    expect(t).toMatch(/^[A-Za-z0-9_-]{31}[A-Za-z0-9]$/);
    expect(JSON.stringify(await phoneOrder(row.id))).not.toContain(t);
    const wrong = [crypto.randomBytes(24).toString('base64url'), 'x', '', `${t}x`, row.id];
    for (const guess of wrong) {
      const r = await viewRoute(request({ t: guess }));
      expect([r.status, (await r.json()).reason]).toEqual([404, 'not_found']);
    }
    await prisma.phoneOrder.update({ where: { id: row.id }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });
    for (const use of [payView, payStart, payNotMine, payOpened]) expect(await reason(use(t))).toBe('not_found');
  });

  it('shows no phone number, no full name, no street', async () => {
    const phone = newPhone();
    const row = await create({ phone, fulfillmentType: 'DELIVERY', address: { line1: '12 Secret Street', city: 'Pune', lat: 12.901, lng: 77.601 } });
    const seen = JSON.stringify(await payView(tokenOf(row)));
    for (const hidden of [phone, 'Rao', 'Secret Street', row.orderId]) expect(seen).not.toContain(hidden);
    expect(seen).toContain('"area":"Pune"');
  });

  it('a link cannot settle a payment of someone else’s order', async () => {
    const [a, b] = [await create(), await create()];
    const other = await payStart(tokenOf(b));
    expect(await reason(pay(tokenOf(a), other.providerOrderId).done)).toBe('not_found');
    const p = rzp.pay((await payStart(tokenOf(a))).providerOrderId);
    expect(await reason(payVerify(tokenOf(a), { providerOrderId: p.order_id, providerPaymentId: p.id, signature: 'f'.repeat(64) }))).toBe('bad_payment');
  });

  it('coming back from Razorpay’s own page checks the payment and returns to the link', async () => {
    const row = await create();
    const t = tokenOf(row);
    rzp.pay((await payStart(t)).providerOrderId);
    const r = await returnRoute(new Request(`http://x/api/pay/return?t=${t}`) as never);
    expect([r.status, r.headers.get('location')]).toEqual([303, `/pay?t=${t}`]);
    expect((await order(row.orderId)).status).toBe('RECEIVED');
    expect((await returnRoute(new Request('http://x/api/pay/return?t=//evil.test') as never)).headers.get('location')).toBe('/');
  });

  it('opened is recorded once, by a tap and not by looking', async () => {
    const row = await create();
    await payView(tokenOf(row));
    expect((await phoneOrder(row.id)).openedAt).toBeNull();
    await payOpened(tokenOf(row));
    const at = (await phoneOrder(row.id)).openedAt;
    await payOpened(tokenOf(row));
    expect((await phoneOrder(row.id)).openedAt).toEqual(at);
    expect(at).not.toBeNull();
  });
});

describe('restaurants stay apart', () => {
  it('another restaurant’s staff cannot see, change, send or cancel', async () => {
    const other = await makeShop();
    const input = body();
    const row = await createPhoneOrder(s, input);
    for (const act of [
      () => phoneOrderDetail(other, row.id), () => updatePhoneOrder(other, row.id, { ...input, branchId: other.branchId }), () => cancelPhoneOrder(other, row.id),
      () => extendPhoneOrder(other, row.id), () => markPhoneOrderSent(other, row.id, 'SMS'), () => sendPhoneOrder(other, row.id, 'SMS'),
    ]) expect(await reason(act())).toBe('not_found');
    expect(await reason(create({ branchId: s.branchId }, other))).toBe('branch_not_found');
    expect(await reason(phoneMenu(other, s.branchId))).toBe('branch_not_found');
    expect((await listPhoneOrders(other)).map((r) => r.id)).not.toContain(row.id);

    h.session = { user: { id: other.userId, role: 'ADMIN' } };
    expect((await detailRoute(request({}), { params: Promise.resolve({ id: row.id }) })).status).toBe(404);
    h.session = null;
    expect((await callerRoute(request({ phone: input.phone }))).status).toBe(401);
  });

  it('caller lookup says nothing about a person this restaurant has not served', async () => {
    const other = await makeShop();
    const phone = newPhone();
    const row = await create({ phone, fulfillmentType: 'DELIVERY', address: { line1: '9 Lake Road', city: 'Pune', lat: 12.901, lng: 77.601 } });
    const nobody = await lookupCaller(other, newPhone());
    expect(await lookupCaller(other, phone)).toEqual(nobody);
    // An unpaid try to order there does not count as served.
    const { customerId } = await order(row.orderId);
    await prisma.order.create({ data: { code: `X-${uid()}`, branchId: other.branchId, customerId, subtotal: 1, total: 1, paymentMethod: 'RAZORPAY', status: 'PAYMENT_PENDING' } });
    expect(await lookupCaller(other, phone)).toEqual(nobody);

    const known = await lookupCaller(s, phone);
    expect(known).toMatchObject({ known: true, name: 'Asha Rao', openPhoneOrder: { id: row.id }, addresses: [{ line: '9 Lake Road, Pune' }], recentOrders: [] });
    // Its address may not be used by the other restaurant either.
    expect((await quotePhoneOrder(other, { ...body({ phone, fulfillmentType: 'DELIVERY', addressId: known.addresses[0]!.id }, other) })).problems.join()).toContain('saved address');
    expect(await reason(create({ phone, fulfillmentType: 'DELIVERY', addressId: known.addresses[0]!.id }, other))).toBe('rejected');
  });

  it('staff, rider and blocked numbers are refused and look unknown', async () => {
    const phone = newPhone();
    await prisma.user.create({ data: { role: 'RIDER', phone: `+91${phone}`, name: 'Rider Name' } });
    expect(await lookupCaller(s, phone)).toMatchObject({ known: false, name: null });
    expect(await reason(create({ phone }))).toBe('number_refused');
  });
});

describe('who may take phone orders', () => {
  const get = (query: string) => new Request(`http://x/?${query}`) as never;
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  /** Every staff route, for one restaurant and one phone order. */
  const all = (shop: Shop, restaurantId: string | undefined, id: string, input = body({}, shop)): Record<string, () => Promise<Response>> => {
    const send = (b: object) => request({ ...b, restaurantId });
    const q = restaurantId ? `restaurantId=${restaurantId}` : '';
    return {
      list: () => listRoute(get(q)), menu: () => menuRoute(get(`${q}&branchId=${shop.branchId}`)), detail: () => detailRoute(get(q), ctx(id)),
      caller: () => callerRoute(send({ phone: input.phone })), quote: () => quoteRoute(send(input)), create: () => createRoute(send(input)),
      update: () => updateRoute(send(input), ctx(id)), sent: () => sentRoute(send({ channel: 'SMS' }), ctx(id)), send: () => sendRoute(send({ channel: 'SMS' }), ctx(id)),
      extend: () => extendRoute(send({}), ctx(id)), cancel: () => cancelRoute(send({}), ctx(id)),
    };
  };
  const statuses = async (routes: Record<string, () => Promise<Response>>) => {
    const out: Record<string, number> = {};
    for (const [name, route] of Object.entries(routes)) out[name] = (await route()).status;
    return out;
  };
  const each = (status: number, names: string[]) => Object.fromEntries(names.map((name) => [name, status]));
  const user = async (role: string) => {
    const u = await prisma.user.create({ data: { role: role as never, name: `${role} person`, email: `who-${uid()}@test.invalid` } });
    h.session = { user: { id: u.id, role } };
    return u;
  };

  it('every other role, and nobody signed in, is refused on every route', async () => {
    const row = await create();
    const routes = all(s, s.restaurantId, row.id);
    const names = Object.keys(routes);
    expect(await statuses(routes)).toEqual(each(401, names));
    expect((await restaurantsRoute()).status).toBe(401);
    for (const role of ['KITCHEN', 'RIDER', 'CUSTOMER', 'DEVELOPER', 'QA', 'GUEST', 'SUPER_ADMIN']) {
      const u = await user(role);
      if (role === 'KITCHEN') await prisma.restaurantUser.create({ data: { userId: u.id, restaurantId: s.restaurantId, role: 'KITCHEN' } });
      expect([role, await statuses(routes)]).toEqual([role, each(403, names)]);
      expect([role, await statuses(all(s, undefined, row.id))]).toEqual([role, each(403, names)]);
      expect((await restaurantsRoute()).status).toBe(403);
    }
    expect((await phoneOrder(row.id)).closedReason).toBeNull();
  });

  it('an ADMIN account with only a kitchen place in the restaurant is refused', async () => {
    const u = await user('ADMIN');
    await prisma.restaurantUser.create({ data: { userId: u.id, restaurantId: s.restaurantId, role: 'KITCHEN' } });
    expect([(await listRoute(get(''))).status, (await listRoute(get(`restaurantId=${s.restaurantId}`))).status]).toEqual([403, 403]);
  });

  it('a restaurant admin cannot reach another restaurant by naming it', async () => {
    const other = await makeShop();
    const row = await create({}, other);
    h.session = { user: { id: s.userId, role: 'ADMIN' } };
    const routes = all(other, other.restaurantId, row.id);
    expect(await statuses(routes)).toEqual(each(403, Object.keys(routes)));
    expect((await listRoute(get(`restaurantId=${s.restaurantId}`))).status).toBe(200);
  });

  it('an assistant works for the named restaurant only, and is written down', async () => {
    const other = await makeShop();
    const theirs = body({}, other);
    const foreign = await createPhoneOrder(other, theirs);
    const assistant = await user('ADMIN_ASSIST');

    const input = body();
    const made = await createRoute(request({ ...input, restaurantId: s.restaurantId }));
    const { phoneOrder: row } = await made.json();
    expect([made.status, row.takenBy]).toEqual([201, { name: 'ADMIN_ASSIST person', role: 'ADMIN_ASSIST' }]);
    expect(await prisma.auditLog.findFirst({ where: { action: 'phone_order.create', entityId: row.id } })).toMatchObject({ actorId: assistant.id, actorRole: 'ADMIN_ASSIST', restaurantId: s.restaurantId });
    expect((await phoneOrder(row.id)).createdById).toBe(assistant.id);

    // No restaurant named, one that is not approved, one that does not exist.
    expect(await statuses(all(s, undefined, row.id))).toEqual(each(400, Object.keys(all(s, undefined, row.id))));
    const waiting = await makeShop();
    await prisma.restaurant.update({ where: { id: waiting.restaurantId }, data: { status: 'PENDING' } });
    for (const id of [waiting.restaurantId, 'nope']) expect((await listRoute(get(`restaurantId=${id}`))).status).toBe(404);

    // Things of another restaurant, asked for under this one.
    const { list, caller, quote, create: make, ...byId } = all(other, s.restaurantId, foreign.id, theirs);
    expect(await statuses(byId)).toEqual(each(404, Object.keys(byId)));
    expect([(await quote()).status, (await make()).status]).toEqual([404, 404]); // its branch
    expect((await (await list()).json()).rows.map((r: PhoneOrderRow) => r.id)).not.toContain(foreign.id);
    expect(await (await caller()).json()).toMatchObject({ known: false, name: null, openPhoneOrder: null });
    const dish = await createRoute(request({ ...body({ lines: [{ menuItemId: other.dal, quantity: 1 }] }), restaurantId: s.restaurantId }));
    expect([dish.status, (await dish.json()).reason]).toEqual([400, 'rejected']);

    const { restaurants } = await (await restaurantsRoute()).json();
    const listed = restaurants.map((r: { id: string }) => r.id);
    expect(listed).toEqual(expect.arrayContaining([s.restaurantId, other.restaurantId]));
    expect(listed).not.toContain(waiting.restaurantId);
    expect(restaurants.find((r: { id: string }) => r.id === s.restaurantId).branches).toEqual([{ id: s.branchId, name: 'Main', city: 'Pune' }]);
  });
});

describe('taking and changing the order', () => {
  it('the same request twice makes one order; past dishes come back', async () => {
    const input = body({ notes: 'No onion' });
    const [a, b] = await Promise.all([createPhoneOrder(s, input), createPhoneOrder(s, input)]);
    expect(a.id).toBe(b.id);
    const { draft } = await phoneOrderDetail(s, a.id);
    expect(draft).toMatchObject({ notes: 'No onion', fulfillmentType: 'PICKUP', lines: [{ menuItemId: s.dal, quantity: 1, available: true }] });
    const t = tokenOf(a);
    await pay(t, (await payStart(t)).providerOrderId).done;
    expect((await lookupCaller(s, input.phone)).recentOrders).toMatchObject([{ code: a.code, total: 300, items: [{ menuItemId: s.dal, available: true }] }]);
  });

  it('the quote is what is charged, and names every problem', async () => {
    const input = body({ lines: [{ menuItemId: s.dal, quantity: 2 }, { menuItemId: s.naan, quantity: 1 }] });
    const q = await quotePhoneOrder(s, input);
    expect([q.total, q.problems]).toEqual([650, []]);
    expect((await createPhoneOrder(s, input)).total).toBe(650);
    expect((await quotePhoneOrder(s, { ...input, couponCode: 'NOSUCH' })).problems.join()).toContain('code');
    expect(await reason(create({ couponCode: 'NOSUCH' }))).toBe('rejected');
    const far = await quotePhoneOrder(s, body({ fulfillmentType: 'DELIVERY', address: { line1: 'Far', city: 'Delhi', lat: 28.6, lng: 77.2 } }));
    expect([far.serviceable, far.problems.length > 0]).toEqual([false, true]);
  });

  it('checks the area before there are dishes: fee, distance, minimum order', async () => {
    const address = (lat: number, lng: number) => ({ branchId: s.branchId, fulfillmentType: 'DELIVERY', lines: [], address: { line1: 'Lake Road', city: 'Pune', lat, lng } });
    const ask = async (b: object) => {
      h.session = { user: { id: s.userId, role: 'ADMIN' } };
      const r = await quoteRoute(request(b));
      return [r.status, await r.json()];
    };
    expect(await ask(address(12.91, 77.61))).toMatchObject([200, { serviceable: true, distanceKm: expect.any(Number), minOrderShort: 0, problems: [] }]);
    const zone = await prisma.deliveryZone.create({ data: { branchId: s.branchId, name: 'Near', type: 'CIRCLE', centerLat: 12.9, centerLng: 77.6, radiusKm: 5, minOrder: 200, feeBrackets: [{ minSubtotal: 0, charge: -1 }, { minSubtotal: 25000, charge: 4000 }, { minSubtotal: 50000, charge: 0 }] } });
    try {
      expect(await ask(address(12.91, 77.61))).toMatchObject([200, { serviceable: true, delivery: 40, minOrderShort: 250, etaMin: expect.any(Number), problems: [] }]);
      const [, far] = await ask(address(13.5, 77.6));
      expect([far.serviceable, far.problems.length > 0]).toEqual([false, true]);
    } finally {
      await prisma.deliveryZone.delete({ where: { id: zone.id } });
    }
    expect((await ask({ ...address(12.91, 77.61), lines: undefined }))[0]).toBe(400);
    expect(() => body({ lines: [] })).toThrow();
  });

  it('a second unpaid order for the same number needs a yes, also when two are saved at once', async () => {
    const input = body();
    const row = await createPhoneOrder(s, input);
    // The answer was lost, the cart changed, and staff press save again.
    const retry = { ...input, lines: [{ menuItemId: s.naan, quantity: 2 }] };
    h.session = { user: { id: s.userId, role: 'ADMIN' } };
    const r = await createRoute(request(retry));
    expect([r.status, await r.json()]).toMatchObject([409, { reason: 'open_order_exists', phoneOrder: { id: row.id, code: row.code } }]);
    expect((await createPhoneOrder(s, { ...retry, allowSecond: true })).id).not.toBe(row.id);
    // The unchanged request is still the same request.
    expect((await createPhoneOrder(s, input)).id).toBe(row.id);

    const phone = newPhone();
    const out = await Promise.all([1, 2].map((quantity) => reason(create({ phone, lines: [{ menuItemId: s.dal, quantity }] }))));
    expect(out.sort()).toEqual(['ok', 'open_order_exists']);
    const paid = (await lookupCaller(s, phone)).openPhoneOrder!;
    await cancelPhoneOrder(s, paid.id);
    expect(await reason(create({ phone }))).toBe('ok');
  });

  it('the phone number stays, a paid or closed order cannot be changed', async () => {
    const input = body();
    const row = await createPhoneOrder(s, input);
    const change = (o: object = {}) => updatePhoneOrder(s, row.id, { ...input, clientRequestId: uid(), ...o });
    expect(await reason(change({ phone: newPhone() }))).toBe('phone_changed');
    const t = tokenOf(row);
    await pay(t, (await payStart(t)).providerOrderId).done;
    expect(await reason(change())).toBe('paid');
    const gone = await create();
    expect((await cancelPhoneOrder(s, gone.id)).stage).toBe('CANCELLED');
    expect((await cancelPhoneOrder(s, gone.id)).stage).toBe('CANCELLED');
    expect((await payView(tokenOf(gone))).state).toBe('CANCELLED');
    expect(await reason(extendPhoneOrder(s, gone.id))).toBe('closed');
  });

  it('more time never shortens, and opens an ended link again', async () => {
    const row = await create({ expiresInMin: 60 });
    expect((await extendPhoneOrder(s, row.id, 10)).expiresAt).toBe(row.expiresAt);
    await expireAt(row.id, 2 * MIN);
    expect((await payView(tokenOf(row))).state).toBe('EXPIRED');
    await extendPhoneOrder(s, row.id, 10);
    expect((await payView(tokenOf(row))).state).toBe('OPEN');
  });

  it('one number cannot be flooded', async () => {
    const phone = newPhone();
    const first = await create({ phone });
    const { customerId } = await order(first.orderId);
    for (let i = 0; i < 9; i++) {
      await prisma.order.create({ data: { code: `F-${uid()}`, branchId: s.branchId, customerId, subtotal: 1, total: 1, paymentMethod: 'RAZORPAY', status: 'CANCELLED_BY_ADMIN', source: 'PHONE', phoneOrder: { create: { restaurantId: s.restaurantId, branchId: s.branchId, callerName: 'x', tokenHash: uid(), expiresAt: new Date(), createdById: s.userId, createdAt: new Date(Date.now() - 2 * 3_600_000), closedReason: 'EXPIRED' } } } });
    }
    expect(await reason(create({ phone, allowSecond: true }))).toBe('too_many');
  });
});

describe('sending', () => {
  it('automatic: only when set up, once a minute, three times, and a failure is not counted', async () => {
    const row = await create();
    expect(await reason(sendPhoneOrder(s, row.id, 'SMS'))).toBe('not_configured');
    h.senders = { sms: true, whatsapp: false };
    h.sms.mockResolvedValueOnce({ ok: false });
    expect(await reason(sendPhoneOrder(s, row.id, 'SMS'))).toBe('send_failed');
    const both = await Promise.all([reason(sendPhoneOrder(s, row.id, 'SMS')), reason(sendPhoneOrder(s, row.id, 'SMS'))]);
    expect(both.sort()).toEqual(['ok', 'send_too_soon']);
    expect(h.sms).toHaveBeenCalledTimes(2);
    expect(h.sms.mock.calls[1]![0]).toMatchObject({ template: 'phone-order.pay', body: row.message });
    await prisma.phoneOrder.update({ where: { id: row.id }, data: { sendCount: 3, lastSentAt: new Date(Date.now() - 5 * MIN) } });
    expect(await reason(sendPhoneOrder(s, row.id, 'SMS'))).toBe('send_limit');
    expect((await markPhoneOrderSent(s, row.id, 'WHATSAPP')).stage).toBe('SENT');
  });
});

describe('the caller is not the staff member', () => {
  it('first-order offers and the signup bonus wait for the caller’s own first order', async () => {
    await prisma.offer.create({ data: { name: 'Welcome', type: 'FIRST_ORDER', flatOff: 50, restaurantId: s.restaurantId, autoApply: true, perUserLimit: 1, isActive: true } as never });
    const on = { isActive: true, phoneCheckEnabled: true, ipCheckEnabled: false };
    await prisma.signupBonusConfig.upsert({ where: { id: 'singleton' }, create: on, update: on });
    try {
      const phone = newPhone();
      const u = await prisma.user.create({ data: { role: 'CUSTOMER', phone: `+91${phone}` } });
      await grantSignupBonus(u.id, { phone: `+91${phone}` });
      const row = await create({ phone });
      expect(row.total).toBe(300);
      const grant = await prisma.signupBonusGrant.findUniqueOrThrow({ where: { userId: u.id } });
      expect(grant.remainingOrders).toBeGreaterThan(0);
      expect(await prisma.offerRedemption.count({ where: { userId: u.id } })).toBe(0);
    } finally {
      await prisma.signupBonusConfig.updateMany({ data: { isActive: false } });
      await prisma.offer.updateMany({ where: { restaurantId: s.restaurantId }, data: { isActive: false } });
    }
  });

  it('a new caller’s account is unverified and marked, so signing in themselves counts as signing up', async () => {
    const row = await create();
    const o = await order(row.orderId);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: o.customerId } })).toMatchObject({ role: 'CUSTOMER', phoneVerifiedAt: null, createdByPhoneOrder: true });
  });
});
