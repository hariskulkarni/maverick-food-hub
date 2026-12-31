/** transitionOrder: what closing, refunding and self-delivering an order does to the rest of it. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';

const h = vi.hoisted(() => ({ order: null as any, assignment: null as any, tx: null as any, takeBack: vi.fn(), release: vi.fn() }));

vi.mock('@/server/db', () => ({
  prisma: { order: { findFirstOrThrow: async () => ({ ...h.order }) }, payment: { count: async () => 0 }, $transaction: vi.fn(async (fn: any) => fn(h.tx)) },
}));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn() } }));
vi.mock('@/server/payments', () => ({ youpiEnabledForRestaurant: vi.fn() }));
vi.mock('@/server/payments/online', () => ({ isOnlineMethod: vi.fn(), startOnlinePayment: vi.fn() }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/dispatch/hooks', () => ({ onOrderTransition: vi.fn() }));
vi.mock('@/server/order-benefits', async () => ({
  ...(await vi.importActual<typeof import('@/server/order-benefits')>('@/server/order-benefits')),
  releaseOrderBenefitsOnCancel: h.release,
  takeBackEarnedPoints: h.takeBack,
}));
vi.mock('@/server/signup-bonus', () => ({ restoreSignupBonusForOrder: vi.fn(async () => {}), commitSignupBonusForOrder: vi.fn(async () => {}) }));
vi.mock('@/server/rider-trip-pay', () => ({ addDeliveryExtras: vi.fn(async () => 0), payCancelledTrip: vi.fn() }));
vi.mock('@/server/challenges', () => ({ refreshChallengeProgressForOrder: vi.fn(async () => {}) }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => {}) }));

import { prisma } from '@/server/db';
import { transitionOrder } from '@/server/orders';

const go = (next: string, opts = {}) => transitionOrder('o1', next as any, opts);

beforeEach(() => {
  vi.clearAllMocks();
  h.order = { id: 'o1', code: 'C1', status: 'READY', fulfillmentType: 'DELIVERY', subtotal: 0, customerId: 'u1', customer: null, branchId: 'b1', reservationId: null, freebieRuleId: null, branch: { restaurantId: 'r1', restaurant: { parentId: null } } };
  h.assignment = null;
  const quiet = () => ({ findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []), updateMany: vi.fn(async () => ({ count: 0 })), deleteMany: vi.fn(async () => ({ count: 1 })), update: vi.fn(), create: vi.fn(), count: vi.fn(async () => 0), upsert: vi.fn(async () => ({ id: 'l1' })) });
  const models: any = {
    order: { ...quiet(), updateMany: vi.fn(async ({ data }: any) => { Object.assign(h.order, data); return { count: 1 }; }), findUniqueOrThrow: async () => ({ ...h.order }) },
    riderAssignment: { ...quiet(), findUnique: vi.fn(async () => h.assignment) },
  };
  h.tx = new Proxy(models, { get: (t, k: string) => (t[k] ??= quiet()) });
});

describe('a delivered order stays delivered while a refund runs', () => {
  it.each(['REFUND_PENDING', 'REFUND_INITIATED'])('%s changes nothing', async (next) => {
    h.order.status = 'DELIVERED';
    expect((await go(next)).status).toBe('DELIVERED');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('a completed full refund closes it and takes the earned points back', async () => {
    h.order.status = 'DELIVERED';
    expect((await go('REFUNDED')).status).toBe('REFUNDED');
    expect(h.takeBack.mock.calls[0][1]).toBe('o1');
  });
});

describe('a restaurant closes a READY delivery order itself', () => {
  it('delivered by own staff: the cash record a rider left behind is removed, not waived', async () => {
    expect((await go('DELIVERED', { noActiveRider: true })).status).toBe('DELIVERED');
    expect(h.tx.codCollection.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'o1', status: 'PENDING_COLLECTION' } });
    expect(h.tx.codCollection.updateMany).not.toHaveBeenCalled();
  });
  it.each(['DELIVERED', 'CANCELLED_BY_RESTAURANT'])('%s is refused when a rider took the order at that moment', async (next) => {
    h.assignment = { id: 'a1', riderId: 'rd1', status: 'ACCEPTED' };
    await expect(go(next, { noActiveRider: true })).rejects.toThrow(/rider has just taken/);
  });
});

describe('a rider delivers', () => {
  it('is credited the earnings without an old tip nobody paid', async () => {
    h.order.status = 'OUT_FOR_DELIVERY';
    h.assignment = { id: 'a1', riderId: 'rd1', status: 'PICKED_UP', earningsAmt: new Prisma.Decimal(90), tipAmt: new Prisma.Decimal(50) };
    h.tx.riderAssignment.updateMany.mockResolvedValue({ count: 1 });
    await go('DELIVERED', { skipRiderIncentives: true });
    const { data } = h.tx.riderProfile.update.mock.calls[0][0];
    expect(Number(data.totalEarnings.increment)).toBe(40);
    expect(data).not.toHaveProperty('totalTips');
  });
});

describe('cancelling', () => {
  it('releases the table booking and returns wallet, points and codes', async () => {
    Object.assign(h.order, { status: 'RECEIVED', fulfillmentType: 'DINE_IN', reservationId: 'res1' });
    await go('CANCELLED_BY_RESTAURANT', { note: 'No table' });
    expect(h.tx.order.update).toHaveBeenCalledWith({ where: { id: 'o1' }, data: { reservationId: null } });
    expect(h.tx.reservation.updateMany).toHaveBeenCalledWith({ where: { id: 'res1', status: 'SEATED' }, data: { status: 'CONFIRMED' } });
    expect(h.release.mock.calls[0][1]).toBe('o1');
    expect(h.order.cancelReason).toBe('No table');
  });
});
