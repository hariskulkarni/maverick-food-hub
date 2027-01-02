/** A test order takes nothing of value from anybody and gives nothing: money, points, limits, stock, rewards, ratings. Each case also runs live, where it does count. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  process.env.NEXTAUTH_SECRET ??= 'fake-secret-for-tests';
  delete process.env.REDIS_URL;
  return { session: null as null | { user: { id: string; role: string; phoneVerified: boolean } }, sms: vi.fn(async (_: { template?: string; body: string }) => ({ ok: true })) };
});
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: h.sms, whatsapp: h.sms, email: vi.fn(async () => ({ ok: true })) }, phoneOrderSenders: () => ({ sms: false, whatsapp: false }) }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/push/staff-orders', () => ({ pushNewOrderToStaff: vi.fn(async () => undefined) }));
vi.mock('@/server/rider-push', () => ({ notifyRidersOfNewOrder: vi.fn(async () => undefined) }));
vi.mock('@/server/batch-dispatch', () => ({ maybeOfferAsBatch: vi.fn(async () => undefined) }));
vi.mock('@/server/operating-hours', () => ({ isBranchOpenAt: () => ({ isOpen: true, label: 'Open' }), isScheduledTimeInsideOpenWindow: () => true }));

import { POST as quoteRoute } from '@/app/api/checkout/quote/route';
import { GET as pendingRoute } from '@/app/api/customer/feedback/pending/route';
import { POST as feedbackRoute } from '@/app/api/customer/orders/[id]/feedback/route';
import { POST as orderRoute } from '@/app/api/orders/route';
import { prisma } from '@/server/db';
import { firstOrderUsed } from '@/server/offers';
import { placeOrder, transitionOrder } from '@/server/orders';
import { setPaymentMode, type PaymentMode } from '@/server/payments/mode';
import { PhoneOrderBody, cancelPhoneOrder, createPhoneOrder, quotePhoneOrder, updatePhoneOrder, type Staff } from '@/server/phone-orders';
import { refundOrder } from '@/server/refunds';
import { mappedAddress, uid } from './fixtures';

const MODES: PaymentMode[] = ['test', 'live'];
let n = 0;
const newPhone = () => `9${String(Date.now()).slice(-6)}${String(++n).padStart(3, '0')}`;
const mode = (m: PaymentMode) => setPaymentMode(m, 'tester');
const post = (body: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as never;
const as = (id: string) => void (h.session = { user: { id, role: 'CUSTOMER', phoneVerified: true } });

async function shop() {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `pmr-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `pmr-${id}`, name: `PMR ${id}`, status: 'ACTIVE', ownerUserId: owner.id, allowFreebies: true } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `pmrb-${id}`, line1: 'x', city: 'y', postalCode: '560001', taxRatePct: 0, packagingFee: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0, latitude: 12.9, longitude: 77.6 } });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'Mains', slug: `m-${id}` } });
  const dish = (name: string, price: number) => prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name, slug: `${name}-${id}`, price } });
  const [dal, sweet] = [await dish('Dal', 500), await dish('Sweet', 50)];
  return { restaurantId: r.id, branchId: b.id, ownerId: owner.id, dal: dal.id, sweet: sweet.id };
}
type Shop = Awaited<ReturnType<typeof shop>>;

/** ₹1000 in the wallet, 200 points and a signup bonus of ₹20 per order. */
async function customer() {
  const u = await prisma.user.create({ data: { role: 'CUSTOMER', phone: `+91${newPhone()}`, phoneVerifiedAt: new Date() } });
  await prisma.wallet.create({ data: { userId: u.id, balance: 1000 } });
  await prisma.loyaltyAccount.create({ data: { userId: u.id, pointsBalance: 200 } });
  await prisma.signupBonusGrant.create({ data: { userId: u.id, totalAmount: 100, perOrderCap: 20, remainingOrders: 5 } });
  return u.id;
}
const holdings = async (userId: string) => {
  const [w, l, b] = await Promise.all([
    prisma.wallet.findUniqueOrThrow({ where: { userId } }), prisma.loyaltyAccount.findUniqueOrThrow({ where: { userId } }), prisma.signupBonusGrant.findUniqueOrThrow({ where: { userId } }),
  ]);
  return [Number(w.balance), l.pointsBalance, Number(b.pendingAmount) + Number(b.usedAmount), b.remainingOrders];
};
const FULL = [1000, 200, 0, 5];

const cart = (s: Shop) => ({ branchId: s.branchId, items: [{ menuItemId: s.dal, quantity: 1 }] });
const place = async (s: Shop, customerId: string, extra: object = {}) =>
  (await placeOrder({ ...cart(s), customerId, paymentMethod: 'COD', addressId: await mappedAddress(customerId), ...extra })).order;
const deliver = async (id: string) => {
  await prisma.order.update({ where: { id }, data: { status: 'OUT_FOR_DELIVERY' } });
  await transitionOrder(id, 'DELIVERED');
};
const cancel = (id: string) => transitionOrder(id, 'CANCELLED_BY_ADMIN');

beforeEach(async () => {
  h.session = null;
  h.sms.mockClear();
  await mode('live');
});
afterAll(async () => {
  await prisma.siteContent.deleteMany({ where: { key: 'payment-mode' } });
  await prisma.$disconnect();
});

describe('wallet, points and signup bonus', () => {
  it.each(MODES)('%s: the quote is what placeOrder charges', async (m) => {
    await mode(m);
    const [s, c] = [await shop(), await customer()];
    as(c);
    const addressId = await mappedAddress(c);
    const apply = { walletApply: 100, loyaltyApply: 50 };
    const q = await (await quoteRoute(post({ ...cart(s), addressId, ...apply }))).json();
    expect([q.testMode, q.total]).toEqual(m === 'test' ? [true, 500] : [false, 330]);
    const o = await place(s, c, { addressId, ...apply, expectedTotal: q.total });
    expect([Number(o.total), Number(o.walletApplied), Number(o.loyaltyApplied), Number(o.signupBonusApplied)]).toEqual(m === 'test' ? [500, 0, 0, 0] : [330, 100, 50, 20]);
    expect(await holdings(c)).toEqual(m === 'test' ? FULL : [900, 150, 20, 5]);
  });

  it('a test order changes no balance when delivered, refunded or cancelled, also after the switch is off', async () => {
    const [s, c] = [await shop(), await customer()];
    await mode('test');
    const [a, b] = [await place(s, c, { walletApply: 100, loyaltyApply: 50 }), await place(s, c, { walletApply: 100 })];
    await mode('live');
    await deliver(a.id);
    await cancel(b.id);
    expect(await holdings(c)).toEqual(FULL);
    await expect(refundOrder({ orderId: a.id, amount: 100, destination: 'WALLET' } as never)).rejects.toThrow('test order');
    expect(await holdings(c)).toEqual(FULL);
    expect(await prisma.loyaltyTransaction.count({ where: { orderId: { in: [a.id, b.id] } } })).toBe(0);
    const real = await place(s, c);
    await deliver(real.id);
    expect((await holdings(c))[1]).toBeGreaterThan(200);
  });
});

describe('coupons, offers and gifts', () => {
  it('a test order gets the discount and the gift, uses up nothing, and gives nothing back', async () => {
    const [s, c] = [await shop(), await customer()];
    const code = `C${uid()}`.toUpperCase();
    const coupon = await prisma.coupon.create({ data: { code, flatOff: 60, branchId: s.branchId, usageLimit: 1, perUserLimit: 1, isActive: true } as never });
    const offer = await prisma.offer.create({ data: { name: 'Once', type: 'FIXED', flatOff: 40, restaurantId: s.restaurantId, autoApply: true, usageLimit: 1, perUserLimit: 1, isActive: true } as never });
    const rule = await prisma.freebieRule.create({ data: { branchId: s.branchId, menuItemId: s.sweet, name: 'Gift', minOrderAmount: 100, stock: 1 } });
    const used = async () => [
      (await prisma.coupon.findUniqueOrThrow({ where: { id: coupon.id } })).usedCount, (await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } })).usedCount,
      (await prisma.freebieRule.findUniqueOrThrow({ where: { id: rule.id } })).stock,
      await prisma.couponRedemption.count({ where: { userId: c } }), await prisma.offerRedemption.count({ where: { userId: c } }),
    ];
    const gifts = (orderId: string) => prisma.orderItem.count({ where: { orderId, isFreebie: true } });

    await mode('test');
    for (let i = 0; i < 2; i++) {
      const [withCode, auto] = [await place(s, c, { couponCode: code, offerCode: code }), await place(s, c)];
      expect([Number(withCode.discountAmount), Number(auto.discountAmount), await gifts(withCode.id)]).toEqual([60, 40, 1]);
      await (i ? cancel : deliver)(withCode.id);
      await cancel(auto.id);
    }
    expect(await used()).toEqual([0, 0, 1, 0, 0]);

    await mode('live');
    const real = await place(s, c, { couponCode: code, offerCode: code });
    expect([Number(real.discountAmount), await gifts(real.id)]).toEqual([60, 1]);
    expect(await used()).toEqual([1, 0, 0, 1, 0]);

    // A test order cancelled now must not free what the real one took.
    await mode('test');
    await cancel((await place(s, c)).id);
    expect(await used()).toEqual([1, 0, 0, 1, 0]);
  });

  it('a test order is nobody’s first order', async () => {
    const [s, c] = [await shop(), await customer()];
    await prisma.offer.create({ data: { name: 'Welcome', type: 'FIRST_ORDER', flatOff: 50, restaurantId: s.restaurantId, autoApply: true, perUserLimit: 1, isActive: true } as never });
    await mode('test');
    for (let i = 0; i < 2; i++) {
      const o = await place(s, c);
      expect(Number(o.discountAmount)).toBe(50);
      await deliver(o.id);
    }
    expect(await firstOrderUsed(prisma, c)).toBe(false);
    await mode('live');
    expect([Number((await place(s, c)).discountAmount), Number((await place(s, c)).discountAmount)]).toEqual([50, 0]);
  });
});

it.each(MODES)('%s: challenge progress, review request and rating after delivery', async (m) => {
  const [s, c] = [await shop(), await customer()];
  const ch = await prisma.challenge.create({ data: { name: 'One', type: 'ORDER_COUNT', target: 1, rewardType: 'FIXED_OFF', rewardValue: 50, restaurantId: s.restaurantId, isActive: true } });
  await mode(m);
  const o = await place(s, c);
  await deliver(o.id);
  const real = m === 'live' ? 1 : 0;
  expect(await prisma.challengeProgress.count({ where: { challengeId: ch.id } })).toBe(real);
  expect(await prisma.challengeReward.count({ where: { challengeId: ch.id } })).toBe(real);

  const sent = h.sms.mock.calls.map(([x]) => x);
  expect(sent.filter((x) => x.template === 'order.feedback_request')).toHaveLength(real);
  // The customer still hears about the order, and its code says what it is.
  expect(sent.find((x) => x.template === 'order.delivered')?.body).toContain(m === 'test' ? 'TEST-' : 'ORD-');

  as(c);
  expect((await (await pendingRoute()).json()).pending ?? []).toHaveLength(real);
  const rated = await feedbackRoute(post({ overallRating: 1, deliveryRating: 1 }), { params: Promise.resolve({ id: o.id }) });
  expect(rated.status).toBe(real ? 201 : 409);
  expect(await prisma.orderFeedback.count({ where: { orderId: o.id } })).toBe(real);
});

describe('the switch is turned while something is open', () => {
  it('checkout: a readable refusal, one order per press, and no test order handed out as the real one', async () => {
    const [s, c] = [await shop(), await customer()];
    as(c);
    const body = { ...cart(s), addressId: await mappedAddress(c), paymentMethod: 'COD', clientRequestId: uid() };
    const send = async (extra: object = {}) => {
      const r = await orderRoute(post({ ...body, ...extra }));
      return { status: r.status, body: await r.json() };
    };
    await mode('test');
    expect(await send()).toEqual({ status: 400, body: { error: 'Flavrly is in test mode now and takes no real orders. Load the page again.' } });
    // No test keys here, and still the reason is the mode, not "choose another way to pay".
    expect((await send({ paymentMethod: 'RAZORPAY' })).body.error).toContain('test mode');

    const trial = await send({ testMode: true });
    expect(trial.body.orderCode).toMatch(/^TEST-/);
    await mode('live');
    expect((await send({ testMode: true })).body.orderId).toBe(trial.body.orderId); // the answer was lost, same page
    expect((await send({ testMode: true, clientRequestId: uid() })).body.error).toContain('takes real orders again');

    const real = await send(); // the page was loaded again
    expect(real.body.orderCode).toMatch(/^ORD-/);
    expect((await send()).body.orderId).toBe(real.body.orderId);
    expect(await prisma.order.count({ where: { customerId: c } })).toBe(2);
  });

  it('phone order: a change keeps the mode or is refused, and a test order does not block a real one', async () => {
    const s = await shop();
    const staff: Staff = { restaurantId: s.restaurantId, userId: s.ownerId, role: 'ADMIN' };
    const phone = newPhone();
    const body = (o: object = {}) =>
      PhoneOrderBody.parse({ phone, callerName: 'Asha', branchId: s.branchId, fulfillmentType: 'PICKUP', lines: [{ menuItemId: s.dal, quantity: 1 }], clientRequestId: uid(), ...o });
    const two = { lines: [{ menuItemId: s.dal, quantity: 2 }] };
    const orderOf = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });

    await mode('test');
    const trial = await createPhoneOrder(staff, body());
    const changed = await updatePhoneOrder(staff, trial.id, body(two));
    expect(await orderOf(changed.orderId)).toMatchObject({ isTest: true });

    await mode('live');
    const { problems } = await quotePhoneOrder(staff, { ...body(two), phoneOrderId: trial.id });
    expect(problems[0]).toContain('This is a test order');
    await expect(updatePhoneOrder(staff, trial.id, body())).rejects.toThrow('This is a test order');
    expect((await orderOf(changed.orderId)).status).toBe('PAYMENT_PENDING'); // refused before anything was closed

    const real = await createPhoneOrder(staff, body());
    expect(await orderOf(real.orderId)).toMatchObject({ isTest: false });
    await mode('test');
    await expect(updatePhoneOrder(staff, real.id, body(two))).rejects.toThrow('This is a real order');
    expect((await orderOf(real.orderId)).status).toBe('PAYMENT_PENDING');
    await cancelPhoneOrder(staff, trial.id);
  });
});
