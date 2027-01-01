/**
 * Real Postgres: what the cart promises is what the order charges, limits hold under simultaneous orders,
 * repeating challenges start again, and the daily sales report adds up.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.NEXTAUTH_SECRET ??= 'fake-secret-for-tests';
  delete process.env.REDIS_URL;
  return { session: null as null | { user: { id: string; role: string } }, scope: { branchIds: [] as string[] } };
});
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/reports/admin-branch', () => ({ requireAdminReportScope: async () => ({ ...h.scope, owner: null }) }));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: vi.fn(async () => undefined) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/push/staff-orders', () => ({ pushNewOrderToStaff: vi.fn(async () => undefined) }));
vi.mock('@/server/rider-push', () => ({ notifyRidersOfNewOrder: vi.fn(async () => undefined) }));
vi.mock('@/server/batch-dispatch', () => ({ maybeOfferAsBatch: vi.fn(async () => undefined) }));
vi.mock('@/server/operating-hours', () => ({ isBranchOpenAt: () => ({ isOpen: true, label: 'Open' }), isScheduledTimeInsideOpenWindow: () => true }));

import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { placeOrder } from '@/server/orders';
import { issueRewardForCompletion, listChallengesForCustomer, refreshChallengeProgressForOrder } from '@/server/challenges';
import { POST as quoteRoute } from '@/app/api/checkout/quote/route';
import { GET as dailySales } from '@/app/api/admin/reports/daily-sales/route';
import { mappedAddress, uid } from './fixtures';

const code = () => `D${uid().toUpperCase()}`;
async function shop(deliveryFee = 40) {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `d-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `d-${id}`, name: `D ${id}`, status: 'ACTIVE', ownerUserId: owner.id } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `db-${id}`, line1: 'x', city: 'y', postalCode: '560001', taxRatePct: 5, packagingFee: 10, baseDeliveryFee: deliveryFee, perKmDeliveryFee: 0, latitude: 12.9, longitude: 77.6 } });
  const dish = async (name: string, price: number) => {
    const c = await prisma.category.create({ data: { branchId: b.id, name, slug: `${name}-${id}` } });
    return prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name, slug: `i-${name}-${id}`, price } });
  };
  return { restaurantId: r.id, branchId: b.id, main: await dish('dal', 300), sweet: await dish('halwa', 99.99) };
}
type Shop = Awaited<ReturnType<typeof shop>>;
async function customer() {
  const u = await prisma.user.create({ data: { role: 'CUSTOMER', phone: `+9170${Math.random().toString().slice(2, 10)}`, phoneVerifiedAt: new Date() } });
  h.session = { user: { id: u.id, role: 'CUSTOMER' } };
  return { id: u.id, phone: u.phone, addressId: await mappedAddress(u.id) };
}
type Customer = Awaited<ReturnType<typeof customer>>;
const offer = (s: Shop, o: Record<string, unknown>) =>
  prisma.offer.create({ data: { name: 'Offer', type: 'FIXED', restaurantId: s.restaurantId, perUserLimit: 1, isActive: true, autoApply: true, ...o } as never });
const both = (s: Shop) => [{ menuItemId: s.main.id, quantity: 1 }, { menuItemId: s.sweet.id, quantity: 1 }];

async function quote(s: Shop, more: Record<string, unknown> = {}) {
  const res = await quoteRoute(new Request('http://x', { method: 'POST', body: JSON.stringify({ branchId: s.branchId, items: both(s), ...more }) }) as never);
  return { status: res.status, body: await res.json() };
}
const place = (s: Shop, c: Customer, typed?: string) =>
  placeOrder({ branchId: s.branchId, customerId: c.id, addressId: c.addressId, items: both(s), paymentMethod: 'COD', fulfillmentType: 'DELIVERY', couponCode: typed, offerCode: typed } as never);

/** The cart asks without the address fee rules, checkout with them: both must name the discount the order then gets. */
async function promisedAndCharged(s: Shop, c: Customer, typed?: string) {
  const cart = (await quote(s, { couponCode: typed, autoCoupon: true, listOffers: true })).body;
  const checkout = (await quote(s, { couponCode: typed, addressId: c.addressId })).body;
  const { order } = await place(s, c, typed);
  const charged = { discount: Number(order.discountAmount), delivery: Number(order.deliveryFee), total: Number(order.total) };
  expect(cart.discountAmount).toBe(charged.discount);
  expect({ discount: checkout.discountAmount, delivery: checkout.deliveryFee, total: checkout.total }).toEqual(charged);
  return { ...charged, code: cart.code, list: cart.offerList };
}

beforeEach(() => { h.session = null; });
afterAll(() => prisma.$disconnect());

describe('the cart promises what the order charges', () => {
  it('an offer code for one category', async () => {
    const s = await shop();
    const mine = code();
    const o = await offer(s, { code: mine, autoApply: false, type: 'PERCENTAGE', percentOff: 10 });
    await prisma.offerCategoryScope.create({ data: { offerId: o.id, categoryId: s.sweet.categoryId } });
    const r = await promisedAndCharged(s, await customer(), mine);
    expect(r.discount).toBe(10);
    expect(r.code).toMatchObject({ applied: true, offerId: o.id, amountOff: 10 });
  });

  it('a code of the Coupons screen', async () => {
    const s = await shop();
    const mine = code();
    await prisma.coupon.create({ data: { code: mine, branchId: s.branchId, flatOff: 60, minOrderAmount: 300 } });
    expect((await promisedAndCharged(s, await customer(), mine)).discount).toBe(60);
  });

  it('a code next to an automatic offer: the larger one, never both', async () => {
    const s = await shop();
    await offer(s, { flatOff: 50 });
    const [small, large] = [code(), code()];
    await prisma.coupon.create({ data: { code: small, branchId: s.branchId, flatOff: 30 } });
    await offer(s, { code: large, autoApply: false, flatOff: 80 });
    const lost = await promisedAndCharged(s, await customer(), small);
    expect([lost.discount, lost.code.applied, !!lost.code.message]).toEqual([50, false, true]);
    expect((await promisedAndCharged(s, await customer(), large)).discount).toBe(80);
  });

  it('a stack larger than the food, and a free delivery', async () => {
    const s = await shop();
    await offer(s, { flatOff: 300, stackable: true });
    await offer(s, { flatOff: 300, stackable: true });
    expect((await promisedAndCharged(s, await customer())).discount).toBe(399.99);
    const t = await shop();
    await offer(t, { rewardConfig: { freeDelivery: true } });
    expect(await promisedAndCharged(t, await customer())).toMatchObject({ discount: 0, delivery: 0 });
  });

  it('a code-only offer is listed, not promised, and the list shows nothing internal', async () => {
    const s = await shop();
    const mine = code();
    await offer(s, { code: mine, autoApply: false, flatOff: 80, usageLimit: 9, createdById: null });
    const r = await promisedAndCharged(s, await customer());
    expect(r.discount).toBe(0);
    // Platform offers of other tests in this database may be listed too.
    expect(r.list.map((e: any) => e.offer.code).filter((c: string) => !c?.startsWith('FIRST-'))).toEqual([mine]);
    expect(JSON.stringify(r.list)).not.toMatch(/usedCount|usageLimit|createdById/);
  });

  it('a used-up code says so', async () => {
    const s = await shop();
    const c = await customer();
    const mine = code();
    await prisma.coupon.create({ data: { code: mine, branchId: s.branchId, flatOff: 60, perUserLimit: 1 } });
    await place(s, c, mine);
    expect((await quote(s, { couponCode: mine })).body).toMatchObject({ discountAmount: 0, code: { applied: false, usedUp: true } });
    await expect(place(s, c, mine)).rejects.toThrow(/already used/);
  });
});

describe('limits', () => {
  it('simultaneous orders cannot pass the limits of an offer or a coupon', async () => {
    const s = await shop();
    const [a, b] = [code(), code()];
    const o = await offer(s, { code: a, autoApply: false, flatOff: 50, usageLimit: 2, perUserLimit: 1 });
    const k = await prisma.coupon.create({ data: { code: b, branchId: s.branchId, flatOff: 50, usageLimit: 2, perUserLimit: 1 } });
    const people = await Promise.all(Array.from({ length: 4 }, customer));
    await Promise.allSettled(people.flatMap((c) => [place(s, c, a), place(s, c, a)]));
    await Promise.allSettled(people.flatMap((c) => [place(s, c, b), place(s, c, b)]));
    expect(await prisma.offerRedemption.count({ where: { offerId: o.id } })).toBe(2);
    expect(await prisma.couponRedemption.count({ where: { couponId: k.id } })).toBe(2);
  });

  it('a cart larger than an order, and guessing codes', async () => {
    const s = await shop();
    expect((await quote(s, { items: [{ menuItemId: s.main.id, quantity: 51 }] })).status).toBe(400);
    expect((await quote(s, { items: Array.from({ length: 101 }, () => both(s)[0]) })).status).toBe(400);
    await customer();
    const seen: number[] = [];
    for (let i = 0; i < 61; i++) seen.push((await quote(s, { couponCode: `X${i}` })).status);
    expect([seen.slice(0, 60).every((x) => x === 200), seen[60]]).toEqual([true, 429]);
  });
});

describe('repeating challenges', () => {
  const LAST_MONTH = new Date(Date.now() - 40 * 86_400_000);
  const challenge = (s: Shop, o: Record<string, unknown> = {}) =>
    prisma.challenge.create({ data: { name: 'Monthly', type: 'ORDER_COUNT', window: 'MONTHLY', target: 1, rewardType: 'FREE_DELIVERY', rewardValue: 0, restaurantId: s.restaurantId, perCustomerLimit: 1, validFrom: new Date(0), ...o } as never });
  async function deliver(s: Shop, c: Customer) {
    const { order } = await place(s, c);
    await prisma.order.update({ where: { id: order.id }, data: { status: 'DELIVERED', deliveredAt: new Date() } });
    await refreshChallengeProgressForOrder(order.id);
  }

  it('can be won once a month, every month, and its free delivery works', async () => {
    const s = await shop();
    const ch = await challenge(s);
    const c = await customer();
    const won = () => prisma.challengeReward.count({ where: { challengeId: ch.id, userId: c.id } });
    await deliver(s, c);
    await deliver(s, c);
    expect(await won()).toBe(1);

    await prisma.$executeRaw`UPDATE "ChallengeReward" SET "issuedAt" = ${LAST_MONTH} WHERE "challengeId" = ${ch.id}`;
    await prisma.$executeRaw`UPDATE "ChallengeProgress" SET "metadata" = '{}', "updatedAt" = ${LAST_MONTH} WHERE "challengeId" = ${ch.id}`;
    const row = (await listChallengesForCustomer(c.id)).find((x: any) => JSON.stringify(x).includes(ch.id));
    expect(JSON.stringify(row)).toContain('"completed":false');
    await deliver(s, c);
    expect(await won()).toBe(2);

    const reward = await prisma.challengeReward.findFirstOrThrow({ where: { challengeId: ch.id }, include: { offer: true } });
    expect(await promisedAndCharged(s, c, reward.offer!.code!)).toMatchObject({ discount: 0, delivery: 0 });
  });

  it('two completions at the same moment give one reward', async () => {
    const s = await shop();
    const ch = await challenge(s);
    const c = await customer();
    await Promise.allSettled(Array.from({ length: 5 }, () => issueRewardForCompletion(ch as never, c.id, c.phone, null)));
    expect(await prisma.challengeReward.count({ where: { challengeId: ch.id } })).toBe(1);
  });
});

it('daily sales: discounts are off the net, wallet orders are in it, and each row adds up', async () => {
  const s = await shop();
  const c = await customer();
  h.scope.branchIds = [s.branchId];
  const order = (n: string, o: Record<string, number>) =>
    prisma.order.create({ data: { code: `${n}-${uid()}`, branchId: s.branchId, customerId: c.id, paymentMethod: 'COD', status: 'DELIVERED', placedAt: new Date('2031-03-03T10:00:00Z'), total: 0, subtotal: 0, ...o } });
  const paid = await order('A', { subtotal: 500, discountAmount: 100, taxAmount: 20, deliveryFee: 40, packagingFee: 10, total: 470 });
  await order('B', { subtotal: 200, taxAmount: 10, walletApplied: 210, total: 0 });
  await prisma.refund.create({ data: { orderId: paid.id, amount: 70 } as never });
  const csv = await (await dailySales(new NextRequest('http://localhost/x?from=2031-03-01&to=2031-03-05'))).text();
  expect(csv.trim().split('\n')[1]!.trim().split(',')).toEqual(['2031-03-03', '2', '700.00', '100.00', '600.00', '30.00', '40.00', '10.00', '680.00', '70.00', '610.00']);
});
