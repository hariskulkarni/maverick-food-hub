/**
 * Real Postgres: a first-order discount is used once per person. Not again after deleting the account and registering
 * with the same phone, not twice by simultaneous orders, not by leaving the first one unpaid. Also: another
 * customer's reward code, a delivery address without a map position, and the signup-bonus race.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.NEXTAUTH_SECRET ??= 'fake-secret-for-tests';
  delete process.env.REDIS_URL;
  return { session: null as null | { user: { id: string; role: string; phoneVerified: boolean } } };
});
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/otp', () => ({ verifyOtp: vi.fn(async () => true) }));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: vi.fn(async () => undefined) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/push/staff-orders', () => ({ pushNewOrderToStaff: vi.fn(async () => undefined) }));
vi.mock('@/server/rider-push', () => ({ notifyRidersOfNewOrder: vi.fn(async () => undefined) }));
vi.mock('@/server/batch-dispatch', () => ({ maybeOfferAsBatch: vi.fn(async () => undefined) }));
vi.mock('@/server/operating-hours', () => ({ isBranchOpenAt: () => ({ isOpen: true, label: 'Open' }), isScheduledTimeInsideOpenWindow: () => true }));

import { PICKUP_PREPAID } from '@/lib/checkout-helpers';
import { prisma } from '@/server/db';
import { placeOrder, transitionOrder } from '@/server/orders';
import { markOrderPaymentFailed } from '@/server/payments/reconcile';
import { holdSignupBonusForOrder, grantSignupBonus } from '@/server/signup-bonus';
import { issueRewardForCompletion } from '@/server/challenges';
import { BenefitUnavailableError } from '@/server/order-benefits';
import { POST as deleteAccount } from '@/app/api/customer/delete-account/route';
import { POST as verifyPhone } from '@/app/api/customer/phone/verify/route';
import { POST as eligible } from '@/app/api/customer/offers/eligible/route';
import { POST as applyCode } from '@/app/api/customer/offers/apply-code/route';
import { POST as quote } from '@/app/api/checkout/quote/route';
import { POST as orderRoute } from '@/app/api/orders/route';
import { mappedAddress, uid } from './fixtures';

type Shop = { restaurantId: string; branchId: string; itemId: string };
let n = 0;
const newPhone = () => `+919${String(Date.now()).slice(-6)}${String(++n).padStart(3, '0')}`;
const customer = async (phone: string | null = newPhone()) => {
  const u = await prisma.user.create({ data: { role: 'CUSTOMER', phone, phoneVerifiedAt: phone ? new Date() : null } });
  return { id: u.id, phone };
};
const as = (id: string) => void (h.session = { user: { id, role: 'CUSTOMER', phoneVerified: true } });

async function shop(): Promise<Shop> {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `fo-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `fo-${id}`, name: `FO ${id}`, status: 'ACTIVE', ownerUserId: owner.id } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `fob-${id}`, line1: 'x', city: 'y', postalCode: '560001', taxRatePct: 0, packagingFee: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0, latitude: 12.9, longitude: 77.6 } });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'Mains', slug: `m-${id}` } });
  const i = await prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name: 'Dal', slug: `dal-${id}`, price: 300 } });
  return { restaurantId: r.id, branchId: b.id, itemId: i.id };
}
const firstOrderOffer = (s: Shop, o: Record<string, unknown> = {}) =>
  prisma.offer.create({ data: { name: 'Welcome', type: 'FIRST_ORDER', flatOff: 50, restaurantId: s.restaurantId, autoApply: true, perUserLimit: 1, isActive: true, ...o } as never });
const place = async (s: Shop, customerId: string, extra: Record<string, unknown> = {}) =>
  placeOrder({ branchId: s.branchId, customerId, items: [{ menuItemId: s.itemId, quantity: 1 }], paymentMethod: 'COD', fulfillmentType: 'DELIVERY', addressId: await mappedAddress(customerId), ...extra } as never);
const off = (r: Awaited<ReturnType<typeof placeOrder>>) => Number(r.order.discountAmount);
const redeemed = (userId: string) => prisma.offerRedemption.count({ where: { userId } });
const json = async (r: Response) => ({ status: r.status, body: await r.json() });
const post = (body: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as never;
const finish = (orderId: string) => prisma.order.update({ where: { id: orderId }, data: { status: 'DELIVERED' } });

beforeEach(() => { h.session = null; });
afterAll(() => prisma.$disconnect());

describe('first-order offer: once per person', () => {
  it('delete the account, register again with the same phone: no second discount, in cart, quote or order', async () => {
    const s = await shop();
    await firstOrderOffer(s);
    const a = await customer();
    const first = await place(s, a.id);
    expect(off(first)).toBe(50);
    await finish(first.order.id);
    as(a.id);
    expect((await deleteAccount()).status).toBe(200);

    const again = await customer(a.phone);
    as(again.id);
    const cart = { branchId: s.branchId, cart: [{ menuItemId: s.itemId, unitPrice: 300, quantity: 1 }] };
    expect((await json(await eligible(post(cart)))).body.bestPick.totalAmountOff).toBe(0);
    const q = await json(await quote(post({ branchId: s.branchId, fulfillmentType: 'PICKUP', items: [{ menuItemId: s.itemId, quantity: 1 }] })));
    expect(q.body.total).toBe(300);
    expect(off(await place(s, again.id))).toBe(0);
    expect(await redeemed(again.id)).toBe(0);

    // Someone else, and an account deleted without ever ordering, still get theirs.
    const b = await customer();
    as(b.id);
    expect((await deleteAccount()).status).toBe(200);
    expect(off(await place(s, (await customer(b.phone)).id))).toBe(50);
  });

  it('keeps no readable phone: only a keyed hash, also on the signup bonus', async () => {
    const s = await shop();
    const a = await customer();
    await prisma.signupBonusGrant.create({ data: { userId: a.id, totalAmount: 50, perOrderCap: 50, remainingOrders: 1, phoneSnapshot: a.phone } });
    await finish((await place(s, a.id)).order.id);
    as(a.id);
    await deleteAccount();
    const digits = a.phone!.slice(-10);
    const kept = JSON.stringify([await prisma.orderedPhone.findMany(), await prisma.signupBonusGrant.findMany({ where: { userId: a.id } }), await prisma.user.findUnique({ where: { id: a.id } })]);
    expect(kept).not.toContain(digits);
    expect((await prisma.orderedPhone.findMany({ orderBy: { createdAt: 'desc' }, take: 1 }))[0]!.phoneHash).toMatch(/^[0-9a-f]{64}$/);

    // The bonus still recognises the phone.
    const on = { isActive: true, phoneCheckEnabled: true, ipCheckEnabled: false };
    await prisma.signupBonusConfig.upsert({ where: { id: 'singleton' }, create: on, update: on });
    const [same, other] = [await customer(a.phone), await customer()];
    await grantSignupBonus(same.id, { phone: same.phone! });
    await grantSignupBonus(other.id, { phone: other.phone! });
    const active = (userId: string) => prisma.signupBonusGrant.count({ where: { userId, revokedAt: null } });
    expect([await active(same.id), await active(other.id)]).toEqual([0, 1]);
    await prisma.signupBonusConfig.updateMany({ data: { isActive: false } });
  });

  it('signup bonus given at Google sign-in is tied to the phone once proven: not again after deleting the account', async () => {
    const on = { isActive: true, phoneCheckEnabled: true, ipCheckEnabled: false };
    await prisma.signupBonusConfig.upsert({ where: { id: 'singleton' }, create: on, update: on });
    try {
      const phone = newPhone();
      const google = async () => {
        const u = await customer(null);
        await grantSignupBonus(u.id, { phone: null });
        as(u.id);
        expect((await verifyPhone(post({ phone, code: '1234' }))).status).toBe(200);
        return prisma.signupBonusGrant.findUniqueOrThrow({ where: { userId: u.id } });
      };
      const first = await google();
      expect([first.phoneSnapshot, first.revokedAt]).toEqual([phone, null]);
      // As on accounts verified before this change: the grant never learned the phone.
      await prisma.signupBonusGrant.update({ where: { id: first.id }, data: { phoneSnapshot: null } });
      expect((await deleteAccount()).status).toBe(200);
      expect((await prisma.signupBonusGrant.findUniqueOrThrow({ where: { id: first.id } })).phoneSnapshot).toMatch(/^[0-9a-f]{64}$/);
      expect((await google()).revokedAt).not.toBeNull();
    } finally {
      await prisma.signupBonusConfig.updateMany({ data: { isActive: false } });
    }
  });

  it('a challenge reward keeps no readable phone and still counts it', async () => {
    const ch = await prisma.challenge.create({ data: { name: 'First', type: 'ORDER_COUNT', target: 1, rewardType: 'FIXED_OFF', rewardValue: 50, isActive: false } });
    const a = await customer();
    expect(await issueRewardForCompletion(ch as any, a.id, a.phone, null)).toBeTruthy();
    as(a.id);
    await deleteAccount();
    const kept = await prisma.challengeReward.findFirstOrThrow({ where: { userId: a.id } });
    expect(kept.phoneSnapshot).toMatch(/^[0-9a-f]{64}$/);
    const [same, other] = [await customer(a.phone), await customer()];
    expect(await issueRewardForCompletion(ch as any, same.id, same.phone, null)).toBeNull();
    expect(await issueRewardForCompletion(ch as any, other.id, other.phone, null)).toBeTruthy();
  });

  it('changing the number does not free the old one for another first order', async () => {
    const s = await shop();
    await firstOrderOffer(s);
    const a = await customer();
    await place(s, a.id);
    as(a.id);
    expect(await json(await verifyPhone(post({ phone: newPhone(), code: '1234' })))).toMatchObject({ status: 200, body: { status: 'verified' } });
    expect(off(await place(s, (await customer(a.phone)).id))).toBe(0);
  });

  it('simultaneous orders, each with a different first-order code: one discount', async () => {
    for (let round = 0; round < 4; round++) {
      const s = await shop();
      const codes = await Promise.all(Array.from({ length: 5 }, async () => (await firstOrderOffer(s, { autoApply: false, code: `F${uid().toUpperCase()}` })).code!));
      const a = await customer();
      const res = await Promise.allSettled(codes.map((offerCode) => place(s, a.id, { offerCode })));
      expect(res.some((r) => r.status === 'fulfilled')).toBe(true);
      for (const r of res) if (r.status === 'rejected') expect(String(r.reason)).toMatch(/only for your first order|Order_addressId_fkey/);
      expect(await redeemed(a.id)).toBe(1);
    }
  });

  it('simultaneous orders with the "first order only" coupon and a first-order offer: one discount', async () => {
    for (let round = 0; round < 4; round++) {
      const s = await shop();
      const coupon = await prisma.coupon.create({ data: { code: `W${uid().toUpperCase()}`, description: '[FIRST_ORDER] Welcome', flatOff: 50, perUserLimit: 5, branchId: s.branchId } });
      const offer = await firstOrderOffer(s, { autoApply: false, code: `F${uid().toUpperCase()}` });
      const a = await customer();
      await Promise.allSettled([place(s, a.id, { couponCode: coupon.code }), place(s, a.id, { offerCode: offer.code }), place(s, a.id, { couponCode: coupon.code })]);
      expect((await redeemed(a.id)) + (await prisma.couponRedemption.count({ where: { userId: a.id } }))).toBe(1);
      expect(off(await place(s, a.id, { couponCode: coupon.code }))).toBe(0);
    }
  });

  it('an unpaid first order keeps its discount until it is cancelled', async () => {
    const s = await shop();
    await firstOrderOffer(s);
    const a = await customer();
    const { order } = await place(s, a.id);
    await prisma.order.update({ where: { id: order.id }, data: { status: 'PAYMENT_PENDING' } });
    expect(await markOrderPaymentFailed(order.id, 'test')).toBe(true);
    const other = await firstOrderOffer(s, { autoApply: false, code: `F${uid().toUpperCase()}` });
    const second = await place(s, a.id, { offerCode: other.code });
    expect(off(second)).toBe(0);
    for (const id of [order.id, second.order.id]) await transitionOrder(id, 'CANCELLED_BY_CUSTOMER');
    expect(off(await place(s, a.id))).toBe(50);
  });

  it('deleting the account while ordering cannot give the discount away twice, and nothing deadlocks', async () => {
    const s = await shop();
    await firstOrderOffer(s);
    for (let i = 0; i < 12; i++) {
      const a = await customer();
      as(a.id);
      const [order, gone] = await Promise.allSettled([place(s, a.id), deleteAccount()]);
      expect(gone.status === 'fulfilled' && [200, 409].includes(gone.value.status), JSON.stringify(gone)).toBe(true);
      if (order.status === 'rejected') expect(String(order.reason)).toMatch(/only for your first order|Order_addressId_fkey/);
      if (gone.status !== 'fulfilled' || gone.value.status !== 200) continue;
      await place(s, (await customer(a.phone)).id);
      const ids = (await prisma.order.findMany({ where: { branchId: s.branchId, createdAt: { gte: new Date(Date.now() - 60_000) }, offerRedemptions: { some: {} } }, select: { customerId: true } })).map((o) => o.customerId);
      const people = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, phone: true } });
      const mine = people.filter((p) => p.id === a.id || p.phone === a.phone);
      expect(mine.length).toBeLessThanOrEqual(1);
    }
  });
});

describe("another customer's reward code", () => {
  it('is unknown to everyone but its owner: list, code box, quote and order', async () => {
    const s = await shop();
    const [owner, thief] = [await customer(), await customer()];
    const code = `R${uid().toUpperCase()}`;
    const challenge = await prisma.challenge.create({ data: { name: 'Five orders', type: 'ORDER_COUNT', target: 5, rewardType: 'FIXED_OFF', rewardValue: 80, restaurantId: s.restaurantId } as never });
    const offer = await prisma.offer.create({ data: { name: 'Reward', type: 'FIXED', flatOff: 80, code, restaurantId: s.restaurantId, perUserLimit: 1, usageLimit: 1, isActive: true } as never });
    await prisma.challengeReward.create({ data: { challengeId: challenge.id, userId: owner.id, offerId: offer.id } });
    const cart = { branchId: s.branchId, cart: [{ menuItemId: s.itemId, unitPrice: 300, quantity: 1 }] };
    const items = [{ menuItemId: s.itemId, quantity: 1 }];

    as(thief.id);
    expect(JSON.stringify((await json(await eligible(post(cart)))).body)).not.toContain(code);
    const [known, unknown] = [await json(await applyCode(post({ ...cart, code }))), await json(await applyCode(post({ ...cart, code: 'NOSUCHCODE' })))];
    expect(known).toEqual(unknown);
    expect((await json(await quote(post({ branchId: s.branchId, fulfillmentType: 'PICKUP', items, couponCode: code })))).body.total).toBe(300);
    expect(off(await place(s, thief.id, { offerCode: code, couponCode: code }))).toBe(0);
    expect(await prisma.offerRedemption.count({ where: { offerId: offer.id } })).toBe(0);

    as(owner.id);
    expect((await json(await applyCode(post({ ...cart, code })))).body.winner.result.amountOff).toBe(80);
    expect(off(await place(s, owner.id, { offerCode: code }))).toBe(80);
  });
});

describe('delivery address without a map position', () => {
  it('cannot be delivered to until it has one, and pickup cannot be paid in cash', async () => {
    const s = await shop();
    const a = await customer();
    as(a.id);
    const address = await prisma.address.create({ data: { userId: a.id, line1: '1 Road', city: 'y', postalCode: '560001' } });
    const body = { branchId: s.branchId, addressId: address.id, items: [{ menuItemId: s.itemId, quantity: 1 }], paymentMethod: 'COD', fulfillmentType: 'DELIVERY' };
    const refused = await json(await orderRoute(post(body)));
    expect(refused).toMatchObject({ status: 400, body: { error: expect.stringMatching(/on the map/) } });
    expect(await prisma.order.count({ where: { customerId: a.id } })).toBe(0);
    const cashPickup = await json(await orderRoute(post({ ...body, addressId: undefined, fulfillmentType: 'PICKUP' })));
    expect(cashPickup).toEqual({ status: 400, body: { error: PICKUP_PREPAID } });
    await prisma.address.update({ where: { id: address.id }, data: { latitude: 12.901, longitude: 77.601 } });
    expect((await orderRoute(post(body))).status).toBe(200);
  });
});

describe('signup bonus used up by another order', () => {
  it('is a refusal the customer can read, not a server error', async () => {
    const s = await shop();
    const a = await customer();
    const { order } = await place(s, a.id);
    await prisma.signupBonusGrant.create({ data: { userId: a.id, totalAmount: 50, perOrderCap: 50, remainingOrders: 5, pendingAmount: 50 } });
    await expect(prisma.$transaction((tx) => holdSignupBonusForOrder(tx, a.id, order.id, 50))).rejects.toBeInstanceOf(BenefitUnavailableError);
  });

  it('racing orders through the API answer 200 or 400, never 500', async () => {
    const s = await shop();
    const seen: number[] = [];
    for (let round = 0; round < 4; round++) {
      const a = await customer();
      as(a.id);
      await prisma.signupBonusGrant.create({ data: { userId: a.id, totalAmount: 50, perOrderCap: 50, remainingOrders: 5 } });
      const body = { branchId: s.branchId, items: [{ menuItemId: s.itemId, quantity: 1 }], paymentMethod: 'COD', fulfillmentType: 'DELIVERY', addressId: await mappedAddress(a.id) };
      seen.push(...(await Promise.all(Array.from({ length: 6 }, () => orderRoute(post(body))))).map((r) => r.status));
      expect(Number((await prisma.signupBonusGrant.findUniqueOrThrow({ where: { userId: a.id } })).pendingAmount)).toBe(50);
    }
    expect(seen.filter((x) => x !== 200 && x !== 400)).toEqual([]);
    expect(seen).toContain(400); // the race really happened
  });
});
