import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  user: 'u1',
  prisma: {
    order: { count: vi.fn() },
    menuItem: { findFirst: vi.fn(), findMany: vi.fn() },
    offer: { findMany: vi.fn(), findFirst: vi.fn() },
    offerRedemption: { groupBy: vi.fn() }
  }
}));
vi.mock('@/server/db', () => ({ prisma: h.prisma }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: h.user, role: 'CUSTOMER' } }) }));

import { POST as eligible } from '@/app/api/customer/offers/eligible/route';
import { POST as applyCode } from '@/app/api/customer/offers/apply-code/route';

const call = (route: typeof eligible, body: object) => route(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as never);
const cart = (quantity = 1, lines = 1) => Array.from({ length: lines }, () => ({ menuItemId: 'm1', unitPrice: 500, quantity }));
const offer = {
  id: 'o1', name: 'Rs 100 off', description: 'd', type: 'FIXED', code: 'TEST100', isActive: true, validFrom: new Date(0), validTo: null, priority: 0,
  stackable: false, autoApply: false, restaurantId: null, branchId: null, issuedChannel: 'ANY', redeemChannel: 'ANY', minCustomerOrders: 0, rewardConfig: null,
  perUserLimit: 1, usageLimit: 50, usedCount: 7, createdById: 'staff1', flatOff: 100, percentOff: null, minOrderAmount: null, maxDiscount: null,
  appliesToCategories: [], appliesToItems: [], schedules: []
};

beforeEach(() => {
  vi.resetAllMocks();
  h.prisma.order.count.mockResolvedValue(1);
  h.prisma.menuItem.findFirst.mockResolvedValue({ branch: { id: 'b1', restaurantId: 'r1' } });
  h.prisma.menuItem.findMany.mockResolvedValue([]);
  h.prisma.offer.findMany.mockResolvedValue([offer]);
  h.prisma.offerRedemption.groupBy.mockResolvedValue([]);
  h.prisma.offer.findFirst.mockResolvedValue(null);
});

describe('customer offers', () => {
  it.each([['eligible', eligible], ['apply-code', applyCode]] as const)('%s: refuses a cart larger than an order can be', async (_n, route) => {
    for (const c of [cart(1e9), cart(1, 101)]) expect((await call(route, { code: 'TEST100', branchId: 'b1', cart: c })).status).toBe(400);
    expect(h.prisma.offer.findMany).not.toHaveBeenCalled();
    expect((await call(route, { code: 'TEST100', branchId: 'b1', cart: cart(50, 100) })).status).toBe(200);
  });

  it('a challenge reward is looked up only for the customer who earned it', async () => {
    const mine = { OR: [{ challengeReward: { is: null } }, { challengeReward: { is: { userId: 'u1' } } }] };
    await call(eligible, { branchId: 'b1', cart: cart() });
    await call(applyCode, { code: 'TEST100', branchId: 'b1', cart: cart() });
    for (const [q] of h.prisma.offer.findMany.mock.calls) expect(q.where.AND).toContainEqual(mine);
    h.prisma.offer.findMany.mockResolvedValue([]);
    await call(applyCode, { code: 'TEST100', branchId: 'b1', cart: cart() });
    expect(h.prisma.offer.findFirst.mock.calls[0][0].where.AND).toContainEqual(mine);
  });

  it('answers without usage counts or staff ids, and keeps what the cart shows', async () => {
    const a = await (await call(eligible, { branchId: 'b1', cart: cart() })).json();
    const b = await (await call(applyCode, { code: 'TEST100', branchId: 'b1', cart: cart() })).json();
    expect(a.bestPick.winners[0]).toMatchObject({ offer: { id: 'o1', name: 'Rs 100 off', code: 'TEST100', autoApply: false }, result: { amountOff: 100 } });
    expect(b.winner).toMatchObject({ offer: { id: 'o1', name: 'Rs 100 off' }, result: { amountOff: 100 } });
    expect(JSON.stringify([a, b])).not.toMatch(/usedCount|usageLimit|createdById/);
  });

  it('a code-only offer is listed but never promised as an automatic saving', async () => {
    const auto = { ...offer, id: 'o2', code: null, autoApply: true, flatOff: 30 };
    h.prisma.offer.findMany.mockImplementation(async (q: any) => (q.where.autoApply ? [auto] : [offer, auto]));
    const { evaluations, bestPick } = await (await call(eligible, { branchId: 'b1', cart: cart() })).json();
    expect(evaluations.map((e: any) => e.offer.id).sort()).toEqual(['o1', 'o2']);
    expect(bestPick.winners.map((w: any) => w.offer.id)).toEqual(['o2']);
    expect(bestPick.totalAmountOff).toBe(30);
  });

  it('code guessing is limited per person', async () => {
    h.user = 'guesser';
    const codes = [];
    for (let i = 0; i < 21; i++) codes.push((await call(applyCode, { code: `X${i}`, branchId: 'b1', cart: cart() })).status);
    expect(codes.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(codes[20]).toBe(429);
  });
});
