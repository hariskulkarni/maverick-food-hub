/** The restaurant is alerted once per order: at placement (cash), or when the payment releases it (online). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ order: null as any, arrivals: 1, db: null as any, push: vi.fn(), unaccepted: vi.fn() }));

vi.mock('@/server/db', () => ({ prisma: new Proxy({}, { get: (_t, k: string) => h.db?.[k] }) }));
vi.mock('@/server/push/staff-orders', () => ({ pushNewOrderToStaff: h.push, alertUnacceptedOrder: h.unaccepted }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn() }));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => {}) } }));
vi.mock('@/server/payments', () => ({ youpiEnabledForRestaurant: vi.fn(async () => false) }));
vi.mock('@/server/payments/online', () => ({ isOnlineMethod: (m: string) => m === 'RAZORPAY', startOnlinePayment: vi.fn(async () => ({})), precheckYoupiPayment: vi.fn() }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/dispatch/hooks', () => ({ onOrderTransition: vi.fn() }));
vi.mock('@/server/offers', () => ({ loadAndApplyOffers: async () => ({ winners: [] }), loadOfferByCode: async () => null, recordRedemption: vi.fn() }));
vi.mock('@/server/freebies', () => ({ resolveQualifyingFreebie: async () => null, grantFreebieTx: vi.fn(), restoreFreebieStock: vi.fn() }));
vi.mock('@/server/happy-hours', () => ({ loadRulesForRestaurant: async () => [], priceForItem: vi.fn(), priceForCombo: (c: any) => ({ rule: null, originalPrice: c.price, effectivePrice: c.price }) }));
vi.mock('@/server/signup-bonus', () => ({ previewSignupBonusForUser: async () => ({ appliedAmount: 0 }), holdSignupBonusForOrder: vi.fn(), commitSignupBonusForOrder: vi.fn(), restoreSignupBonusForOrder: vi.fn() }));
vi.mock('@/server/novaryq/push', () => ({ enqueueNovaryqPush: vi.fn(), enqueueNovaryqCancel: vi.fn(), enqueueNovaryqComplete: vi.fn() }));
vi.mock('@/server/audit', () => ({ audit: vi.fn() }));

import { runEscalationScan } from '@/server/escalations';
import { placeOrder, transitionOrder } from '@/server/orders';

const settle = () => new Promise((r) => setTimeout(r, 0));
const place = (paymentMethod: string) =>
  placeOrder({ branchId: 'b1', customerId: 'u1', addressId: 'a1', fulfillmentType: 'DELIVERY', items: [{ comboId: 'c1', quantity: 1 }], paymentMethod } as any);

beforeEach(() => {
  vi.clearAllMocks();
  h.push.mockResolvedValue({ targets: 1, sent: 1 });
  h.arrivals = 1;
  h.order = { id: 'o1', code: 'C1', status: 'PAYMENT_PENDING', fulfillmentType: 'PICKUP', subtotal: 300, customerId: 'u1', customer: null, branchId: 'b1', branch: { restaurantId: 'r1', restaurant: { parentId: null } } };
  const quiet = () => ({ findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []), updateMany: vi.fn(async () => ({ count: 1 })), update: vi.fn(), create: vi.fn(async () => ({ id: 'x', createdAt: new Date() })), count: vi.fn(async () => 0), upsert: vi.fn() });
  const branch = { id: 'b1', isActive: true, hours: [], taxRatePct: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0, packagingFee: 0, latitude: 12.9, longitude: 77.6, serviceRadiusKm: 7, restaurantId: 'r1', restaurant: { status: 'ACTIVE', parentId: null, allowFreebies: false, selfPickupEnabled: true, scheduledOrdersEnabled: true, dineInEnabled: true, autoAcceptOrders: false } };
  const models: any = {
    branch: { ...quiet(), findUniqueOrThrow: async () => branch, findUnique: async () => branch },
    combo: { ...quiet(), findFirst: async () => ({ id: 'c1', name: 'Combo', price: 300, isAvailable: true, items: [{ menuItem: { isAvailable: true } }, { menuItem: { isAvailable: true } }] }) },
    address: { ...quiet(), findFirst: async () => ({ id: 'a1', latitude: 12.9, longitude: 77.6 }) },
    order: { ...quiet(), findFirstOrThrow: async () => ({ ...h.order }), findUniqueOrThrow: async () => h.order, create: async ({ data }: any) => ({ ...data, id: 'o1', code: 'C1' }) },
    orderStatusEvent: { ...quiet(), count: vi.fn(async () => h.arrivals) },
    $transaction: async (fn: any) => fn(h.db),
  };
  h.db = new Proxy(models, { get: (t, k: string) => (t[k] ??= quiet()) });
});

describe('new-order alert', () => {
  it('a cash order alerts once at placement', async () => {
    await place('COD');
    await settle();
    expect(h.push.mock.calls).toEqual([['o1']]);
  });
  it('an online order alerts only when its payment releases it to the kitchen', async () => {
    await place('RAZORPAY');
    await settle();
    expect(h.push).not.toHaveBeenCalled();
    await transitionOrder('o1', 'RECEIVED' as any);
    await settle();
    expect(h.push.mock.calls).toEqual([['o1']]);
  });
  it('an order that reaches the kitchen a second time does not alert again', async () => {
    h.arrivals = 2;
    await transitionOrder('o1', 'RECEIVED' as any);
    await settle();
    expect(h.push).not.toHaveBeenCalled();
  });
  it('a failed alert fails neither the placement nor the release', async () => {
    h.push.mockRejectedValue(new Error('push down'));
    await expect(place('COD')).resolves.toMatchObject({ order: { id: 'o1' } });
    await expect(transitionOrder('o1', 'RECEIVED' as any)).resolves.toMatchObject({ id: 'o1' });
    h.db.orderStatusEvent.count.mockRejectedValue(new Error('db busy'));
    await expect(place('COD')).resolves.toMatchObject({ order: { id: 'o1' } });
    await settle();
  });
});

describe('still-not-accepted alert', () => {
  it('goes out on each scan with the minutes waited, and not before a scheduled order is due', async () => {
    const placedAt = new Date(Date.now() - 12 * 60_000);
    h.db.order.findMany.mockImplementation(async ({ where }: any) =>
      where.status === 'RECEIVED' ? [{ id: 'o1', code: 'C1', placedAt, scheduledFor: null, branch: { hours: [] } }, { branch: { hours: [] }, id: 'later', code: 'C2', placedAt, scheduledFor: new Date(Date.now() + 5 * 3_600_000) }] : []);
    await runEscalationScan();
    expect(h.unaccepted.mock.calls).toEqual([['o1', 12]]);
  });
  it('is silent before the branch opens', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T10:46:00+05:30') });
    try {
      const hours = Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, openMin: 11 * 60, closeMin: 23 * 60 }));
      h.db.order.findMany.mockImplementation(async ({ where }: any) =>
        where.status === 'RECEIVED' ? [{ id: 'o1', code: 'C1', placedAt: new Date('2026-12-28T08:00:00+05:30'), scheduledFor: new Date('2026-12-28T11:00:00+05:30'), branch: { hours } }] : []);
      await runEscalationScan();
      expect(h.unaccepted).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
