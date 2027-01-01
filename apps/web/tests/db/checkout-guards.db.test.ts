/**
 * Real Postgres: the total charged is the total seen, rewards and dates have limits on the server too, and an
 * unpaid online order gives its coupon back only when nothing can have been paid.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.NEXTAUTH_SECRET ??= 'fake-secret-for-tests';
  delete process.env.REDIS_URL;
  return { session: null as unknown, razorpay: 'UNPAID', phonepe: 'FAILED' };
});
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: vi.fn(async () => undefined) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/push/staff-orders', () => ({ pushNewOrderToStaff: vi.fn(async () => undefined) }));
vi.mock('@/server/operating-hours', () => ({ isBranchOpenAt: () => ({ isOpen: true, label: 'Open' }), isScheduledTimeInsideOpenWindow: () => true }));
vi.mock('@/server/payments/reconcile', async (real) => ({
  ...(await real<object>()),
  reconcileRazorpayPayment: vi.fn(async () => ({ state: h.razorpay })),
  reconcilePhonePePayment: vi.fn(async () => ({ status: h.phonepe })),
}));

import { prisma } from '@/server/db';
import { POST as orderRoute } from '@/app/api/orders/route';
import { POST as quoteRoute } from '@/app/api/checkout/quote/route';
import { POST as cancelRoute } from '@/app/api/orders/[id]/cancel/route';
import { addDaysToKey, istTodayKey } from '@/lib/ist';
import { orderUnavailable } from '@/server/phone-order-rules';
import { mappedAddress, uid } from './fixtures';

const post = (body: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as never;
const DAY = 86_400_000;

async function setup() {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `g-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `g-${id}`, name: `G ${id}`, status: 'ACTIVE', ownerUserId: owner.id, scheduledOrdersEnabled: true } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `gb-${id}`, line1: 'x', city: 'y', postalCode: '560001', taxRatePct: 5, packagingFee: 10, baseDeliveryFee: 40, perKmDeliveryFee: 0, latitude: 12.9, longitude: 77.6 } });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'Main', slug: `c-${id}` } });
  const dish = await prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name: 'Dal', slug: `i-${id}`, price: 350 } });
  const u = await prisma.user.create({ data: { role: 'CUSTOMER', phone: `+9170${Math.random().toString().slice(2, 10)}`, phoneVerifiedAt: new Date() } });
  h.session = { user: { id: u.id, role: 'CUSTOMER', phoneVerified: true } };
  const body = { branchId: b.id, addressId: await mappedAddress(u.id), items: [{ menuItemId: dish.id, quantity: 1 }] };
  const quote = async (more = {}) => (await quoteRoute(post({ ...body, ...more }))).json();
  const order = async (more = {}) => {
    const res = await orderRoute(post({ ...body, paymentMethod: 'COD', ...more }));
    return { status: res.status, body: await res.json() };
  };
  return { branchId: b.id, dish, userId: u.id, quote, order, orders: () => prisma.order.count({ where: { customerId: u.id } }) };
}

beforeEach(() => { h.razorpay = 'UNPAID'; h.phonepe = 'FAILED'; });
afterAll(() => prisma.$disconnect());

describe('the total the customer saw', () => {
  it('a changed total is refused with the new one, and nothing is ordered until they agree', async () => {
    const s = await setup();
    const seen = (await s.quote()).total;
    await prisma.menuItem.update({ where: { id: s.dish.id }, data: { price: 390 } });
    const refused = await s.order({ expectedTotal: seen });
    const now = (await s.quote()).total;
    expect(refused).toMatchObject({ status: 409, body: { code: 'TOTAL_CHANGED', total: now } });
    expect(now).toBe(Math.round((seen + 42) * 100) / 100); // 40 more, and its tax
    expect(await s.orders()).toBe(0);
    expect((await s.order({ expectedTotal: now })).status).toBe(200);
  });
  it('a lower total is not charged unseen either; a page that sends no total can still order', async () => {
    const s = await setup();
    const { total } = await s.quote();
    expect((await s.order({ expectedTotal: total + 0.01 })).status).toBe(409);
    expect((await s.order()).status).toBe(200);
  });
  it('pressing again after a lost answer finds the order, whatever the price is by then', async () => {
    const s = await setup();
    const clientRequestId = `req-${uid()}`;
    const { total } = await s.quote();
    const first = await s.order({ expectedTotal: total, clientRequestId });
    await prisma.menuItem.update({ where: { id: s.dish.id }, data: { price: 390 } });
    const again = await s.order({ expectedTotal: (await s.quote()).total, clientRequestId });
    expect(again.body.orderId).toBe(first.body.orderId);
    expect(await s.orders()).toBe(1);
  });
});

describe('limits hold on the server', () => {
  it('500 rupees of wallet and 200 points per order, in the quote and in the order', async () => {
    const s = await setup();
    await prisma.wallet.create({ data: { userId: s.userId, balance: 5000 } });
    await prisma.loyaltyAccount.create({ data: { userId: s.userId, pointsBalance: 5000 } });
    const items = [{ menuItemId: s.dish.id, quantity: 5 }];
    const ask = { items, walletApply: 1500, loyaltyApply: 800 };
    expect(await s.quote(ask)).toMatchObject({ walletApplied: 500, loyaltyApplied: 200 });
    const { body } = await s.order(ask);
    const o = await prisma.order.findUniqueOrThrow({ where: { id: body.orderId } });
    expect([Number(o.walletApplied), Number(o.loyaltyApplied)]).toEqual([500, 200]);
    expect(Number((await prisma.wallet.findUniqueOrThrow({ where: { userId: s.userId } })).balance)).toBe(4500);
  });
  it('a scheduled order is at most seven days ahead', async () => {
    const s = await setup();
    const at = (days: number) => s.order({ scheduledFor: new Date(Date.now() + days * DAY).toISOString() });
    expect(await at(8)).toMatchObject({ status: 400, body: { error: expect.stringContaining('7 days') } });
    expect((await at(6)).status).toBe(200);
  });
  it('a dish must be served at the scheduled time, not now: the same answer in quote, order and phone order', async () => {
    const s = await setup();
    const day = addDaysToKey(istTodayKey(), 1);
    const at = (time: string) => ({ scheduledFor: new Date(`${day}T${time}:00+05:30`).toISOString() });
    await prisma.menuItemAvailability.create({ data: { menuItemId: s.dish.id, dayOfWeek: new Date(`${day}T00:00:00Z`).getUTCDay(), startMin: 480, endMin: 600 } });
    const message = (when: string) => expect.stringContaining(`Dal is not served ${when}.`);
    // The menu lets it into the cart when orders for later are allowed: the quote says what to do next.
    expect(await s.quote()).toEqual({ error: 'Dal is not served right now. Choose a time when it is served at checkout.', line: 0 });
    const setLater = (scheduledOrdersEnabled: boolean) => prisma.restaurant.updateMany({ where: { branches: { some: { id: s.branchId } } }, data: { scheduledOrdersEnabled } });
    await setLater(false);
    expect(await s.quote()).toEqual({ error: message('right now'), line: 0 });
    await setLater(true);
    expect(await s.order()).toMatchObject({ status: 400, body: { error: message('right now') } });
    expect(await s.quote(at('20:00'))).toEqual({ error: message('at the chosen time'), line: 0 });
    expect(await s.order(at('20:00'))).toMatchObject({ status: 400, body: { error: message('at the chosen time') } });
    const { total } = await s.quote(at('09:00'));
    const placed = await s.order({ ...at('09:00'), expectedTotal: total });
    expect(placed.status).toBe(200);
    expect(await orderUnavailable(placed.body.orderId)).toBeNull();
    await prisma.order.update({ where: { id: placed.body.orderId }, data: { scheduledFor: null } });
    expect(await orderUnavailable(placed.body.orderId)).toBe('Dal is not served right now.');
  });
  it('a dish that sold out names its line in the cart', async () => {
    const s = await setup();
    await prisma.menuItem.update({ where: { id: s.dish.id }, data: { isAvailable: false } });
    expect(await s.quote()).toEqual({ error: 'Item not available: Dal', line: 0 });
  });
});

describe('cancelling an unpaid online order', () => {
  async function unpaid(providerName: 'razorpay' | 'phonepe' = 'razorpay') {
    const s = await setup();
    const code = `G${uid().toUpperCase()}`;
    await prisma.coupon.create({ data: { branchId: s.branchId, code, flatOff: 40 } });
    await prisma.wallet.create({ data: { userId: s.userId, balance: 100 } });
    const placed = await s.order({ couponCode: code, walletApply: 100 });
    const id = placed.body.orderId as string;
    // As an online order that nobody has paid.
    await prisma.payment.deleteMany({ where: { orderId: id } });
    const method = providerName === 'razorpay' ? 'RAZORPAY' : 'PHONEPE';
    await prisma.order.update({ where: { id }, data: { status: 'PAYMENT_PENDING', paymentMethod: method } });
    await prisma.payment.create({ data: { orderId: id, method, amount: 1, status: 'PENDING', providerName, providerRef: `order_${uid()}` } });
    const cancel = async () => (await cancelRoute(post({}), { params: Promise.resolve({ id }) })).status;
    const state = async () => ({
      status: (await prisma.order.findUniqueOrThrow({ where: { id } })).status,
      wallet: Number((await prisma.wallet.findUniqueOrThrow({ where: { userId: s.userId } })).balance),
      coupon: await prisma.couponRedemption.count({ where: { orderId: id } }),
    });
    return { s, code, cancel, state };
  }
  it('gives coupon and wallet money back, so the next order can use them', async () => {
    const o = await unpaid();
    expect(await o.state()).toEqual({ status: 'PAYMENT_PENDING', wallet: 0, coupon: 1 });
    expect(await o.cancel()).toBe(200);
    expect(await o.state()).toEqual({ status: 'CANCELLED_BY_CUSTOMER', wallet: 100, coupon: 0 });
    expect(await o.cancel()).toBe(200); // pressed twice
    expect(await o.state()).toMatchObject({ wallet: 100 });
    expect((await o.s.order({ couponCode: o.code })).status).toBe(200);
  });
  it.each(['PENDING', 'UNKNOWN', 'CAPTURED'])('keeps everything while Razorpay answers %s', async (answer) => {
    const o = await unpaid();
    h.razorpay = answer;
    expect(await o.cancel()).toBe(409);
    expect(await o.state()).toEqual({ status: 'PAYMENT_PENDING', wallet: 0, coupon: 1 });
  });
  it('keeps everything while a PhonePe page is open', async () => {
    const o = await unpaid('phonepe');
    h.phonepe = 'PENDING';
    expect(await o.cancel()).toBe(409);
    expect((await o.state()).coupon).toBe(1);
  });
  it('is only for the customer of the order, and only before it is paid', async () => {
    const o = await unpaid();
    const mine = h.session;
    h.session = { user: { id: 'somebody-else', role: 'CUSTOMER' } };
    expect(await o.cancel()).toBe(404);
    h.session = mine;
    await prisma.order.updateMany({ where: { customerId: o.s.userId }, data: { status: 'RECEIVED' } });
    expect(await o.cancel()).toBe(409);
  });
});
