import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  session: null as { user: { id: string; role: string } } | null,
  blob: {} as Record<string, unknown>,
  audit: vi.fn(),
  prisma: { order: { findMany: vi.fn(), count: vi.fn() }, riderAssignment: { findMany: vi.fn() }, offer: { findMany: vi.fn() }, offerRedemption: { groupBy: vi.fn() } },
}));
vi.mock('@/server/db', () => ({ prisma: h.prisma }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('@/server/audit', () => ({ audit: h.audit }));
vi.mock('@/server/2fa', () => ({
  getPlatformSecurity: async () => h.blob,
  setPlatformSecurity: async (patch: object) => { h.blob = { ...h.blob, ...patch }; },
}));

import { GET as gmvByDay } from '@/app/api/platform/reports/gmv-by-day/route';
import { GET as riderEarnings } from '@/app/api/platform/reports/rider-earnings/route';
import { PATCH as saveRates } from '@/app/api/platform/settlements/settings/route';
import { loadAndApplyOffers } from '@/server/offers';

const get = (path: string) => new Request(`http://x/${path}?from=2026-12-01&to=2026-12-31`) as never;
const patch = (body: object) => saveRates(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }) as never);
const as = (role: string) => { h.session = { user: { id: 'u1', role } }; };

beforeEach(() => { h.blob = {}; h.audit.mockReset(); as('SUPER_ADMIN'); });

describe('reports', () => {
  it('GMV by day: India day, settlement commission, rider pay without uncharged tips', async () => {
    h.prisma.order.findMany.mockResolvedValue([{
      id: 'o1', code: 'TEST-1', status: 'DELIVERED', placedAt: new Date('2026-12-19T19:00:00Z'), deliveredAt: new Date('2026-12-19T19:30:00Z'),
      paymentMethod: 'COD', fulfillmentType: 'DELIVERY', subtotal: 1000, packagingFee: 20, deliveryFee: 40, discountAmount: 0, signupBonusApplied: 0,
      walletApplied: 0, loyaltyApplied: 0, reservationDepositApplied: 0, taxAmount: 50, total: 1110,
      offerRedemptions: [], couponRedemption: null, payments: [], refunds: [], codCollection: null,
      branch: { restaurant: { commissionPct: 15, paymentFeePct: 2 } }, assignment: { earningsAmt: 90, tipAmt: 50 },
    }]);
    const [head, row] = (await (await gmvByDay(get('gmv'))).text()).trim().split(/\r?\n/).map((l) => l.replace(/^\uFEFF/, '').split(','));
    const cell = (name: string) => row![head!.indexOf(name)];
    expect(row![0]).toBe('2026-12-20'); // 00:30 India time
    expect(Number(cell('commission'))).toBe(150); // 15% of the food, not of 1110
    expect(Number(cell('riderPayouts'))).toBe(40);
  });

  it('rider earnings total leaves out tips nobody was charged', async () => {
    h.prisma.riderAssignment.findMany.mockResolvedValue([{
      riderId: 'r1', baseEarningsAmt: 30, bonusAmt: 10, tipAmt: 50, earningsAmt: 90, rider: { user: { name: 'Test Rider', phone: null } },
    }]);
    const [head, row] = (await (await riderEarnings(get('riders'))).text()).trim().split(/\r?\n/).map((l) => l.replace(/^\uFEFF/, '').split(','));
    expect(Number(row![head!.indexOf('total')])).toBe(40);
    expect(Number(row![head!.indexOf('tipsNotCharged')])).toBe(50);
  });
});

describe('settlement tax rates', () => {
  it('only a super admin may change them', async () => {
    as('ADMIN');
    expect((await patch({ tcsPct: 1, tdsPct: 1 })).status).toBe(403);
    expect(h.blob).toEqual({});
  });
  it('saves and audits valid rates and refuses the rest', async () => {
    for (const bad of [{ tcsPct: -1, tdsPct: 0.1 }, { tcsPct: 0, tdsPct: 11 }, { tcsPct: 0 }]) expect((await patch(bad)).status).toBe(400);
    expect(await (await patch({ tcsPct: 0.5, tdsPct: 0.1 })).json()).toEqual({ tcsPct: 0.5, tdsPct: 0.1 });
    expect(h.audit).toHaveBeenCalledTimes(1);
  });
});

it('an offer the customer has used up does not hide the next best one', async () => {
  const offer = (id: string, value: number) => ({
    id, name: id, type: 'FIXED', isActive: true, validFrom: new Date(0), validTo: null, priority: 0, stackable: false, autoApply: true, code: null,
    restaurantId: null, branchId: null, issuedChannel: 'ANY', redeemChannel: 'ANY', minCustomerOrders: 0, rewardConfig: null, perUserLimit: 1, usageLimit: null, usedCount: 0, flatOff: value, percentOff: null,
    minOrderAmount: null, maxDiscount: null, appliesToCategories: [], appliesToItems: [], schedules: [],
  });
  h.prisma.order.count.mockResolvedValue(3);
  h.prisma.offer.findMany.mockResolvedValue([offer('best', 100), offer('next', 60)]);
  h.prisma.offerRedemption.groupBy.mockResolvedValue([{ offerId: 'best', _count: { offerId: 1 } }]);
  const r = await loadAndApplyOffers({
    cart: [{ menuItemId: 'm1', unitPrice: 500, quantity: 1 }], subtotal: 500, channel: 'ONLINE', branchId: 'b1', restaurantId: 'r1', customerId: 'c1', now: new Date(),
  }, { autoOnly: true });
  expect(r.evaluations.map((e) => [e.offer.id, e.result.eligible]).sort()).toEqual([['best', false], ['next', true]]);
  expect(r.winners.map((w) => w.offer.id)).toEqual(['next']);
});
