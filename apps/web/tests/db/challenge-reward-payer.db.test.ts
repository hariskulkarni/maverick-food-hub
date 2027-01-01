/**
 * Real Postgres: a restaurant's own challenge reward works only there and is its own cost; a reward of Flavrly works
 * at any restaurant and leaves what that restaurant earns unchanged, to the paisa.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.NEXTAUTH_SECRET ??= 'fake-secret-for-tests'; delete process.env.REDIS_URL; });
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: vi.fn(async () => undefined) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/push/staff-orders', () => ({ pushNewOrderToStaff: vi.fn(async () => undefined) }));
vi.mock('@/server/rider-push', () => ({ notifyRidersOfNewOrder: vi.fn(async () => undefined) }));
vi.mock('@/server/batch-dispatch', () => ({ maybeOfferAsBatch: vi.fn(async () => undefined) }));
vi.mock('@/server/operating-hours', () => ({ isBranchOpenAt: () => ({ isOpen: true, label: 'Open' }), isScheduledTimeInsideOpenWindow: () => true }));

import { prisma } from '@/server/db';
import { placeOrder } from '@/server/orders';
import { resolveDiscounts } from '@/server/discounts';
import { releaseOrderBenefitsOnCancel } from '@/server/order-benefits';
import { issueRewardForCompletion, listRewardsForCustomer } from '@/server/challenges';
import { SETTLEMENT_ORDER_SELECT, settlementLineOf } from '@/server/settlement';
import { mappedAddress, uid } from './fixtures';

async function shop() {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `p-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `p-${id}`, name: `P ${id}`, status: 'ACTIVE', ownerUserId: owner.id } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `pb-${id}`, line1: 'x', city: 'y', postalCode: '560001', taxRatePct: 5, packagingFee: 10, baseDeliveryFee: 40, perKmDeliveryFee: 0, latitude: 12.9, longitude: 77.6 } });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'Main', slug: `c-${id}` } });
  const dish = await prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name: 'Dal', slug: `i-${id}`, price: 399.99 } });
  return { restaurantId: r.id, name: r.name, branchId: b.id, dishId: dish.id };
}
type Shop = Awaited<ReturnType<typeof shop>>;
async function customer() {
  const u = await prisma.user.create({ data: { role: 'CUSTOMER', phone: `+9170${Math.random().toString().slice(2, 10)}`, phoneVerifiedAt: new Date() } });
  return { id: u.id, phone: u.phone, addressId: await mappedAddress(u.id) };
}
type Customer = Awaited<ReturnType<typeof customer>>;
const KINDS = {
  fixed: { rewardType: 'FIXED_OFF', rewardValue: 80 },
  percent: { rewardType: 'PERCENT_OFF', rewardValue: 15, rewardMaxDiscount: 50.55 },
  delivery: { rewardType: 'FREE_DELIVERY', rewardValue: 0 },
};
async function reward(c: Customer, kind: keyof typeof KINDS, of: Shop | null) {
  // Not active, so the orders of other tests do not count toward it.
  const ch = await prisma.challenge.create({ data: { name: 'Pays', type: 'ORDER_COUNT', target: 1, isActive: false, restaurantId: of?.restaurantId ?? null, ...KINDS[kind] } as never });
  return (await issueRewardForCompletion(ch as never, c.id, c.phone, null))!.offer.code as string;
}
const place = async (s: Shop, c: Customer, code?: string) =>
  (await placeOrder({ branchId: s.branchId, customerId: c.id, addressId: c.addressId, items: [{ menuItemId: s.dishId, quantity: 1 }], paymentMethod: 'COD', fulfillmentType: 'DELIVERY', couponCode: code, offerCode: code } as never)).order;

/** The settlement line of the delivered order: paid in cash to the restaurant, or online to Flavrly. */
async function settle(orderId: string) {
  await prisma.order.update({ where: { id: orderId }, data: { status: 'DELIVERED', deliveredAt: new Date() } });
  const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: SETTLEMENT_ORDER_SELECT });
  const cfg = { commissionPct: 15, paymentFeePct: 0 };
  const online = { ...o, paymentMethod: 'UPI', codCollection: null, payments: [{ ...o.payments[0]!, providerName: 'razorpay', status: 'CAPTURED', credentialOwnerId: 'platform', extraCapturedAt: null, gatewayFeePaise: null, gatewayTaxPaise: null }] };
  return { cash: settlementLineOf(o, cfg), online: settlementLineOf(online as never, cfg), total: Number(o.total), gst: Number(o.taxAmount) };
}
/** What the restaurant keeps in the end, without the GST it has to hand on and before TDS, which is its own tax credit. */
const earns = (l: Awaited<ReturnType<typeof settle>>['cash']) => Math.round((l.payout + l.collectedByMerchant - l.gstCollected + l.tds) * 100) / 100;

afterAll(() => prisma.$disconnect());

describe('a reward of the restaurant itself', () => {
  it('is refused elsewhere, works at home and is paid by the restaurant', async () => {
    const [home, other, c] = [await shop(), await shop(), await customer()];
    const code = await reward(c, 'fixed', home);
    const branch = await prisma.branch.findUniqueOrThrow({ where: { id: other.branchId } });
    const asked = await resolveDiscounts({ lines: [{ menuItemId: other.dishId, unitPrice: 399.99, quantity: 1 }], branch, fulfillmentType: 'DELIVERY', customerId: c.id, deliveryFee: 40, couponCode: code, offerCode: code } as never);
    expect(asked.code).toMatchObject({ applied: false, message: expect.stringContaining('different restaurant') });
    // An order there gets nothing off, and the code stays good.
    expect(Number((await place(other, c, code)).discountAmount)).toBe(0);
    expect((await listRewardsForCustomer(c.id))[0]!.redeemed).toBe(false);

    const plain = await settle((await place(home, c)).id);
    const order = await place(home, c, code);
    expect(Number(order.discountAmount)).toBe(80);
    const used = await settle(order.id);
    for (const how of ['cash', 'online'] as const) {
      expect(used[how].netAdditions).toBe(0);
      // 80 less food, and no commission (15% and 18% GST on it) on those 80.
      expect(earns(used[how])).toBeCloseTo(earns(plain[how]) - 80 + 12 + 2.16, 2);
    }
  });
});

describe('a reward of Flavrly', () => {
  it.each([['fixed', 80], ['percent', 50.55], ['delivery', 40]] as const)('%s: works anywhere, and the restaurant earns the same', async (kind, worth) => {
    const c = await customer();
    for (const s of [await shop(), await shop()]) {
      const plain = await settle((await place(s, c)).id);
      const used = await settle((await place(s, c, await reward(c, kind, null))).id);
      // The customer saves the reward and the GST on it; Flavrly pays exactly the reward.
      expect(plain.total - used.total).toBeCloseTo(worth + plain.gst - used.gst, 2);
      for (const how of ['cash', 'online'] as const) {
        expect(used[how].netAdditions).toBe(worth);
        expect(used[how].commission).toBe(plain[how].commission);
        expect(earns(used[how])).toBe(earns(plain[how]));
      }
    }
  });
});

it('the reward list says where a code works and whether it is used, also after a cancelled order', async () => {
  const [s, c] = [await shop(), await customer()];
  const [own, anywhere] = [await reward(c, 'fixed', s), await reward(c, 'delivery', null)];
  const list = async () => Object.fromEntries((await listRewardsForCustomer(c.id)).map((r) => [r.offer.code, [r.offer.restaurant?.name ?? null, r.redeemed]]));
  expect(await list()).toEqual({ [own]: [s.name, false], [anywhere]: [null, false] });
  const order = await place(s, c, own);
  expect((await list())[own]).toEqual([s.name, true]);
  await prisma.$transaction((tx) => releaseOrderBenefitsOnCancel(tx, order.id));
  expect((await list())[own]).toEqual([s.name, false]);
});
