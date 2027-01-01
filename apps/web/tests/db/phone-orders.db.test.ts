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
import { handleRazorpayWebhook } from '@/server/payments/razorpay-inbox';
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
import { comboDishes, prisma, uid } from './fixtures';
import { signedEvent, startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

type Shop = Staff & { branchId: string; dal: string; naan: string; keyId: string };
let rzp: FakeRazorpay;
let s: Shop;
let n = 0;
const newPhone = () => `9${String(Date.now()).slice(-6)}${String(++n).padStart(3, '0')}`;
const MIN = 60_000;

async function makeShop(mode: 'test' | 'live' = 'test'): Promise<Shop> {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `po-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `po-${id}`, name: `Spice ${id}`, status: 'ACTIVE', ownerUserId: owner.id, members: { create: { userId: owner.id, role: 'ADMIN' } } } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `pob-${id}`, line1: 'x', city: 'Pune', postalCode: '411001', taxRatePct: 0, packagingFee: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0, latitude: 12.9, longitude: 77.6 } });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'Mains', slug: `m-${id}` } });
  const [dal, naan] = await Promise.all([['Dal', 300], ['Naan', 50]].map(([name, price]) =>
    prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name: String(name), slug: `${name}-${id}`, price: Number(price) } })));
  const keyId = `rzp_${mode}_${id}`;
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

it('offers a combo in the staff menu only while it has dishes to sell', async () => {
  const shop = await makeShop();
  await prisma.combo.create({ data: { branchId: shop.branchId, name: 'Thali', slug: `t-${uid()}`, price: 300, items: await comboDishes(shop.branchId) } });
  await prisma.combo.create({ data: { branchId: shop.branchId, name: 'Empty', slug: `e-${uid()}`, price: 300 } });
  const { combos } = await phoneMenu(shop, shop.branchId);
  expect(Object.fromEntries(combos.map((c) => [c.name, c.isAvailable]))).toEqual({ Thali: true, Empty: false });
});

it('the staff menu follows the time the caller wants', async () => {
  const shop = await makeShop();
  const dish = await prisma.menuItem.findFirstOrThrow({ where: { branchId: shop.branchId } });
  const at = new Date(Date.now() + 2 * 86_400_000);
  // Served all day, but only on the weekday two days from now (Indian time).
  await prisma.menuItemAvailability.create({ data: { menuItemId: dish.id, dayOfWeek: new Date(at.getTime() + 330 * 60_000).getUTCDay(), startMin: 0, endMin: 1439 } });
  const seen = async (when?: string) => {
    const { categories } = await phoneMenu(shop, shop.branchId, when);
    const d = categories.flatMap((c) => c.items).find((i) => i.id === dish.id)!;
    return [d.isAvailable, d.notServed];
  };
  expect(await seen()).toEqual([false, expect.stringMatching(/^Opens at/)]);
  expect(await seen('not a date')).toEqual([false, expect.stringMatching(/^Opens at/)]);
  expect(await seen(at.toISOString())).toEqual([true, null]);
  expect(await seen(new Date(at.getTime() + 86_400_000).toISOString())).toEqual([false, 'Not served at the chosen time']);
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

  it('the quote names the free dish that the order gets', async () => {
    const input = body({ lines: [{ menuItemId: s.dal, quantity: 2 }] });
    expect((await quotePhoneOrder(s, input)).gift).toBeNull();
    const rule = await prisma.freebieRule.create({ data: { branchId: s.branchId, name: 'Gift', menuItemId: s.naan, minOrderAmount: 100, stock: 5 } });
    await prisma.restaurant.update({ where: { id: s.restaurantId }, data: { allowFreebies: true } });
    try {
      const { gift } = await quotePhoneOrder(s, input);
      const made = await createPhoneOrder(s, input);
      const free = await prisma.orderItem.findFirstOrThrow({ where: { order: { code: made.code }, unitPrice: 0 } });
      expect(free.name).toContain(gift);
    } finally {
      await prisma.restaurant.update({ where: { id: s.restaurantId }, data: { allowFreebies: false } });
      await prisma.freebieRule.delete({ where: { id: rule.id } });
    }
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
      expect([far.serviceable, far.problems]).toEqual([false, ['This address is outside our delivery area.']]);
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

describe('Razorpay texts its own payment page', () => {
  let live: Shop;
  beforeAll(async () => { live = await makeShop('live'); });

  const linksOf = (orderId: string) => rzp.links().filter((l) => l.notes?.orderId === orderId);
  const linkOf = (row: PhoneOrderRow) => linksOf(row.orderId).at(-1)!;
  const hook = async (event: string, payload: Record<string, Record<string, unknown>>, id?: string) => {
    const e = signedEvent(event, payload, 'w', id);
    return handleRazorpayWebhook(new Request('http://x', { method: 'POST', body: e.body, headers: e.headers }), live.restaurantId);
  };
  /** The job looks at a payment again only after a while. */
  const later = async (orderId: string, ms = 2 * MIN) => { await prisma.$executeRaw`UPDATE "Payment" SET "updatedAt" = timezone('utc', now()) - ${ms}::int * interval '1 millisecond' WHERE "orderId" = ${orderId}`; };
  const againNow = (id: string) => prisma.phoneOrder.update({ where: { id }, data: { lastSentAt: new Date(Date.now() - 2 * MIN) } });
  const cooked = async (orderId: string) => (await order(orderId)).statusEvents.filter((e) => e.status === 'RECEIVED').length;

  it('saving sends the text at once, with nothing in it but phone, amount, restaurant and code', async () => {
    const phone = newPhone();
    const row = await create({ phone, notes: 'ring the bell' }, live);
    expect(row).toMatchObject({ text: 'SENT', stage: 'SENT', sendCount: 1, canAutoSend: { sms: true, whatsapp: false } });
    const { id: _id, short_url: _u, created_at: _c, status: _s, amount_paid: _a, payments: _p, ...asked } = linkOf(row);
    const { name } = await prisma.restaurant.findUniqueOrThrow({ where: { id: live.restaurantId } });
    const mine = (await order(row.orderId)).payments[0]!;
    expect(asked).toEqual({
      amount: 30000, currency: 'INR', accept_partial: false, expire_by: expect.any(Number), reference_id: mine.id, description: `${name} order ${row.code}`,
      customer: { contact: `+91${phone}` }, notify: { sms: true, email: false }, reminder_enable: false,
      callback_url: expect.stringContaining(`/api/pay/return?t=${tokenOf(row)}`), callback_method: 'get', notes: { orderId: row.orderId, paymentId: mine.id },
    });
    expect(asked.expire_by).toBe(Math.floor(Date.parse(row.expiresAt) / 1000));
    expect(h.sms).not.toHaveBeenCalled();
    expect((await payView(tokenOf(row))).state).toBe('OPEN');
  });

  it('the approved WhatsApp message goes out as well; test keys send nothing', async () => {
    h.senders = { sms: false, whatsapp: true };
    process.env.WHATSAPP_TEMPLATE_PHONE_ORDER_PAY = 'pay';
    const row = await create({}, live);
    expect(row).toMatchObject({ text: 'SENT', sendCount: 1 });
    expect(h.sms).toHaveBeenCalledTimes(1);
    expect(h.sms.mock.calls[0]![0]).toMatchObject({ whatsappTemplate: { name: 'pay', params: [expect.any(String), row.code, '300', expect.any(String)], buttonSuffix: tokenOf(row) } });
    // Either one may fail; the order and the other message stay.
    h.sms.mockResolvedValueOnce({ ok: false });
    expect(await create({}, live)).toMatchObject({ text: 'SENT', sendCount: 1 });
    rzp.fail('POST /payment_links', '500');
    expect(await create({}, live)).toMatchObject({ text: 'FAILED', stage: 'SENT', sendCount: 1 });
    delete process.env.WHATSAPP_TEMPLATE_PHONE_ORDER_PAY;
    h.senders = { sms: false, whatsapp: false };
    const before = rzp.count('POST /payment_links');
    expect(await create()).toMatchObject({ text: null, stage: 'NOT_SENT', canAutoSend: { sms: false } });
    expect(rzp.count('POST /payment_links')).toBe(before);
  });

  it('the text fails: the order is kept, staff are told, and sending again works', async () => {
    for (const mode of ['500', '429', 'drop'] as const) {
      rzp.fail('POST /payment_links', mode);
      const row = await create({}, live);
      expect(row).toMatchObject({ text: 'FAILED', stage: 'NOT_SENT', sendCount: 0 });
      expect((await order(row.orderId)).status).toBe('PAYMENT_PENDING');
      await prisma.payment.updateMany({ where: { orderId: row.orderId }, data: { createdAt: new Date(Date.now() - MIN) } });
      expect(await sendPhoneOrder(live, row.id, 'SMS')).toMatchObject({ text: 'SENT', sendCount: 1 });
      expect(linksOf(row.orderId)).toHaveLength(1);
    }
  });

  it('the answer is lost but the text went out: the payment is found without a webhook', async () => {
    rzp.fail('POST /payment_links', 'accept-then-drop');
    const row = await create({}, live);
    expect(row.text).toBe('FAILED');
    const p = rzp.payLink(linkOf(row).id);
    await later(row.orderId);
    await runRazorpaySweep();
    expect([await cooked(row.orderId), back(p.id)]).toEqual([1, 0]);

    // The same, and Razorpay's event comes first.
    rzp.fail('POST /payment_links', 'accept-then-drop');
    const other = await create({}, live);
    const link = linkOf(other);
    const q = rzp.payLink(link.id);
    await hook('payment_link.paid', { payment_link: { id: link.id, reference_id: link.reference_id, status: 'paid' }, payment: q });
    expect(await cooked(other.orderId)).toBe(1);
  });

  it('"Send again" texts the same page, within the limits', async () => {
    const row = await create({}, live);
    expect(await reason(sendPhoneOrder(live, row.id, 'SMS'))).toBe('send_too_soon');
    await againNow(row.id);
    expect(await sendPhoneOrder(live, row.id, 'SMS')).toMatchObject({ sendCount: 2, text: 'SENT' });
    expect(linksOf(row.orderId)).toHaveLength(1);
    await againNow(row.id);
    rzp.fail('POST /payment_links/:id/notify_by/sms', '429');
    expect(await reason(sendPhoneOrder(live, row.id, 'SMS'))).toBe('send_failed');
    expect((await phoneOrder(row.id)).sendCount).toBe(2);
    await sendPhoneOrder(live, row.id, 'SMS');
    await againNow(row.id);
    expect(await reason(sendPhoneOrder(live, row.id, 'SMS'))).toBe('send_limit');
  });

  it('paid on the page: each webhook, repeated webhooks, and no webhook at all start the kitchen once', async () => {
    const ways: Record<string, (row: PhoneOrderRow, p: Record<string, any>) => Promise<unknown>> = {
      link: (row, p) => hook('payment_link.paid', { payment_link: { id: linkOf(row).id, reference_id: linkOf(row).reference_id, status: 'paid' }, payment: p }),
      payment: (_row, p) => hook('payment.captured', { payment: p }),
      order: (_row, p) => hook('order.paid', { order: rzp.order(p.order_id), payment: p }),
      repeated: async (_row, p) => { for (const id of ['a', 'a', 'b']) await hook('payment.captured', { payment: p }, `${p.id}-${id}`); },
      sweep: async (row) => { await later(row.orderId); await runRazorpaySweep(); },
      list: async (row) => { await later(row.orderId); await listPhoneOrders(live); },
      page: async (row) => { await later(row.orderId); await payView(tokenOf(row)); },
      return: (row) => returnRoute(new Request(`http://x/api/pay/return?t=${tokenOf(row)}&razorpay_payment_link_status=paid`) as never),
    };
    for (const [name, find] of Object.entries(ways)) {
      const row = await create({}, live);
      const p = rzp.payLink(linkOf(row).id);
      await find(row, p);
      expect([name, await cooked(row.orderId), back(p.id)]).toEqual([name, 1, 0]);
      expect((await payView(tokenOf(row))).state).toBe('PAID');
    }
  });

  it('"paid" in the return address or an event is not believed', async () => {
    const row = await create({}, live);
    const link = linkOf(row);
    await returnRoute(new Request(`http://x/api/pay/return?t=${tokenOf(row)}&razorpay_payment_link_status=paid&razorpay_payment_id=pay_x`) as never);
    await hook('payment_link.paid', { payment_link: { id: link.id, reference_id: link.reference_id, status: 'paid' } });
    expect((await order(row.orderId)).status).toBe('PAYMENT_PENDING');
  });

  it('paid on both pages: cooked once, the second payment goes back', async () => {
    const row = await create({}, live);
    const t = tokenOf(row);
    const { providerOrderId } = await payStart(t);
    const first = pay(t, providerOrderId);
    expect(await first.done).toBe('PAID');
    const second = rzp.payLink(linkOf(row).id);
    await later(row.orderId);
    await runRazorpaySweep();
    expect([await cooked(row.orderId), back(first.payment.id), back(second.id)]).toEqual([1, 0, 30000]);
  });

  it('paid on our page: the texted page is closed', async () => {
    const row = await create({}, live);
    const t = tokenOf(row);
    await pay(t, (await payStart(t)).providerOrderId).done;
    await later(row.orderId);
    await runRazorpaySweep();
    expect(linkOf(row).status).toBe('cancelled');
  });

  it('cancel, change and "not my order" close the texted page first', async () => {
    const input = body({}, live);
    const changed = await createPhoneOrder(live, input);
    const old = linkOf(changed);
    const next = await updatePhoneOrder(live, changed.id, { ...input, clientRequestId: uid(), lines: [{ menuItemId: live.naan, quantity: 2 }] });
    expect(next).toMatchObject({ total: 100, text: 'SENT', sendCount: 1 });
    expect([old.status, linkOf(next).status, linkOf(next).amount]).toEqual(['cancelled', 'created', 10000]);

    const cancelled = await create({}, live);
    await cancelPhoneOrder(live, cancelled.id);
    const refused = await create({}, live);
    await payNotMine(tokenOf(refused));
    expect([linkOf(cancelled).status, linkOf(refused).status]).toEqual(['cancelled', 'cancelled']);
  });

  it('staff cancel or change while the customer pays on the texted page: never both, never lost', async () => {
    for (const act of ['cancel', 'change'] as const) {
      const input = body({}, live);
      const row = await createPhoneOrder(live, input);
      const go = () => (act === 'cancel' ? cancelPhoneOrder(live, row.id) : updatePhoneOrder(live, row.id, { ...input, clientRequestId: uid(), lines: [{ menuItemId: live.naan, quantity: 2 }] }));
      const link = linkOf(row);
      const bank = rzp.payLink(link.id, { status: 'authorized' });
      rzp.allowCapture(false);
      expect(await reason(go())).toBe('paying');
      rzp.allowCapture(true);
      expect(link.status).toBe('created');
      Object.assign(bank, { status: 'captured', captured: true });
      expect(await reason(go())).toBe('paid');
      expect([await cooked(row.orderId), back(bank.id)]).toEqual([1, 0]);

      // Paid between our question and the closing.
      const raced = await createPhoneOrder(live, { ...input, clientRequestId: uid(), phone: newPhone() });
      const [out, p] = await Promise.all([reason(cancelPhoneOrder(live, raced.id)), Promise.resolve().then(() => rzp.payLink(linkOf(raced).id))]);
      await later(raced.orderId);
      await runRazorpaySweep();
      expect(back(p.id)).toBe((await cooked(raced.orderId)) ? 0 : 30000);
      expect(['ok', 'paid', 'paying']).toContain(out);
    }
  });

  it('Razorpay does not answer: staff may not cancel, and the page that would not close keeps the order open', async () => {
    const row = await create({}, live);
    rzp.fail('GET /payment_links/:id', '500');
    expect(await reason(cancelPhoneOrder(live, row.id))).toBe('paying');
    rzp.fail('POST /payment_links/:id/cancel', '500');
    expect(await reason(cancelPhoneOrder(live, row.id))).toBe('paying');
    expect((await order(row.orderId)).status).toBe('PAYMENT_PENDING');
    // The closing worked, only its answer was lost.
    rzp.fail('POST /payment_links/:id/cancel', 'accept-then-drop');
    expect(await reason(cancelPhoneOrder(live, row.id))).toBe('ok');
  });

  it('10 minutes: Razorpay keeps its page 15, ours ends at 10 and the job closes it', async () => {
    const row = await create({ expiresInMin: 10 }, live);
    const link = linkOf(row);
    expect(link.expire_by * 1000 - Date.now()).toBeGreaterThan(15 * MIN);
    await expireAt(row.id, MIN);
    await later(row.orderId);
    await runRazorpaySweep();
    expect(link.status).toBe('cancelled');
    // More time does not bring that page back; sending again makes a new one.
    expect(await extendPhoneOrder(live, row.id, 20)).toMatchObject({ text: 'ENDED' });
    await againNow(row.id);
    expect(await sendPhoneOrder(live, row.id, 'SMS')).toMatchObject({ text: 'SENT' });
    expect(linksOf(row.orderId).map((l) => l.status)).toEqual(['cancelled', 'created']);
  });

  it('"More time" moves the end of the texted page', async () => {
    const row = await create({}, live);
    const longer = await extendPhoneOrder(live, row.id, 60);
    expect(linkOf(row).expire_by).toBe(Math.floor(Date.parse(longer.expiresAt) / 1000));
  });

  it('sold out: the texted page is closed', async () => {
    const row = await create({}, live);
    await prisma.menuItem.update({ where: { id: live.dal }, data: { isAvailable: false } });
    await later(row.orderId);
    await runRazorpaySweep();
    await prisma.menuItem.update({ where: { id: live.dal }, data: { isAvailable: true } });
    expect(linkOf(row).status).toBe('cancelled');
  });

  it('paid after the end: cooked when a little late, given back when too late, also on a closed order', async () => {
    for (const [ago, starts] of [[5, 1], [16, 0]] as const) {
      const row = await create({}, live);
      await expireAt(row.id, ago * MIN);
      const p = rzp.payLink(linkOf(row).id);
      await later(row.orderId);
      await runRazorpaySweep();
      expect([ago, await cooked(row.orderId), back(p.id)]).toEqual([ago, starts, starts ? 0 : 30000]);
    }
    const row = await create({}, live);
    await expireAt(row.id, 16 * MIN);
    await sweepUnpaidOnlineOrders();
    expect([(await phoneOrder(row.id)).closedReason, linkOf(row).status]).toEqual(['EXPIRED', 'cancelled']);
    const p = rzp.payLink(linkOf(row).id); // Razorpay does not say that this cannot happen
    await later(row.orderId, 15 * MIN);
    await runRazorpaySweep();
    expect([await cooked(row.orderId), back(p.id)]).toEqual([0, 30000]);
  });

  it('a wrong amount or somebody else’s page never starts the kitchen', async () => {
    const row = await create({}, live);
    rzp.payLink(linkOf(row).id, { amount: 100 });
    await later(row.orderId);
    await runRazorpaySweep();
    const o = await order(row.orderId);
    expect([o.status, o.payments[0]!.errorMessage]).toEqual(['PAYMENT_PENDING', expect.stringContaining('Payment not accepted')]);

    const [a, b] = [await create({}, live), await create({}, live)];
    rzp.payLink(linkOf(b).id);
    const mine = (await order(a.orderId)).payments[0]!;
    await prisma.payment.update({ where: { id: mine.id }, data: { gatewayLinkId: linkOf(b).id } });
    expect((await reconcileRazorpayPayment(mine.id, 'test')).state).toBe('UNKNOWN');
    expect((await order(a.orderId)).status).toBe('PAYMENT_PENDING');
    await hook('payment_link.paid', { payment_link: { id: 'plink_unknown', reference_id: 'somebody', status: 'paid' } });
  });

  it('neither the link nor the number is kept with the payment', async () => {
    const phone = newPhone();
    const row = await create({ phone }, live);
    const stored = JSON.stringify((await order(row.orderId)).payments);
    for (const secret of [phone, tokenOf(row), linkOf(row).short_url]) expect(stored).not.toContain(secret);
  });
});
