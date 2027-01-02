/** The staff app's money and report routes: who gets in, whose data is asked for, and what is never sent. */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string }, rows: {} as Record<string, any>, calls: [] as { model: string; op: string; args: any }[],
  dashboard: vi.fn(), config: vi.fn(),
}));
vi.mock('@/server/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }));
vi.mock('@/server/qr-image', () => ({ qrPngDataUrl: async () => '' }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/pg/dashboards', async (real) => ({ ...(await real<object>()), loadMerchantPgDashboard: h.dashboard }));
vi.mock('@/server/integrations', async (real) => ({ ...(await real<object>()), getConfig: h.config }));
vi.mock('@/server/analytics', () => ({
  bestSellers: async () => [{ name: 'Dal', qty: 3 }], leastSellers: async () => [], riderPerformance: async () => [], salesSeries: async () => [{ day: '2027-01-01', revenue: 5 }],
  customerInsights: async () => ({ customers: 1, repeatRate: 0, avgOrderValue: 5, avgOrdersPerCustomer: 1 }),
}));
vi.mock('@/server/dispatch/insights', () => ({ istToday: () => '2027-01-01', getDispatchInsights: async () => { throw new Error('down'); } }));
vi.mock('@/server/dispatch/settings', () => ({ getJitConfig: async () => ({ promiseSlaMin: 45 }) }));
vi.mock('@/server/platform-analytics', () => Object.fromEntries(
  ['platformKpis', 'gmvSeries', 'topRestaurants', 'topProducts', 'peakHours', 'paymentSplit', 'riderLeaderboard', 'spendDistribution'].map((k) => [k, async () => []])));
vi.mock('@/server/db', () => ({
  prisma: new Proxy({}, {
    get: (_t, model: string) => new Proxy({}, {
      get: (_m, op: string) => async (args: any) => {
        h.calls.push({ model, op, args });
        return h.rows[`${model}.${op}`] ?? (op === 'findMany' || op === 'groupBy' ? [] : op === 'count' ? 0 : null);
      },
    }),
  }),
}));

import { GET as pg } from '@/app/api/app/admin/money/pg/route';
import { GET as upi } from '@/app/api/app/admin/money/upi/route';
import { GET as activity } from '@/app/api/app/admin/reports/activity/route';
import { GET as reports } from '@/app/api/app/admin/reports/route';
import { GET as analytics } from '@/app/api/app/admin/reports/platform/analytics/route';
import { GET as qr } from '@/app/api/app/admin/reports/platform/qr/route';

const askPg = (q = '') => pg(new NextRequest(`http://x/api${q}`));
const restaurantRoutes = [() => askPg(), upi, activity, reports];
const platformRoutes = [analytics, qr];
const mine = { id: 'mine', name: 'Mine', status: 'ACTIVE', approvedAt: new Date(), parentId: null, ownerUserId: 'u1', slug: 'mine', children: [], branches: [] };
const as = (role: string) => { h.user = { id: 'u1', role }; };
const asOwner = () => { as('ADMIN'); h.rows['restaurantUser.findMany'] = [{ restaurantId: 'mine', role: 'ADMIN', restaurant: mine }]; h.rows['restaurant.findMany'] = [mine]; };

beforeEach(() => {
  h.user = null; h.rows = {}; h.calls.length = 0;
  h.config.mockReset(); h.dashboard.mockReset();
  h.dashboard.mockResolvedValue({
    accounts: [{ id: 'a', vpa: 'x@bank', status: 'VERIFIED', legalEntityName: 'X', ifsc: null, accountLast4: '1234', disabledForNewAt: null, accountNumberEnc: 'never' }],
    counts: {}, attempts: [], unmatchedCredits: [], exceptions: [], imports: [], heldOrders: [], health: {},
    refunds: [{ refundId: 'r1', amountPaise: 100, requestedById: 'u1', approvedById: null }, { refundId: 'r2', amountPaise: 100, requestedById: 'u2', approvedById: 'u3' }],
  });
});

describe('who gets in', () => {
  it('nobody without a session', async () => {
    for (const r of [...restaurantRoutes, ...platformRoutes]) expect((await r()).status).toBe(401);
  });
  it.each(['KITCHEN', 'RIDER', 'CUSTOMER', 'ADMIN', 'ADMIN_ASSIST', 'DEVELOPER', 'QA'])('%s does not reach the platform routes', async (role) => {
    as(role);
    for (const r of platformRoutes) expect((await r()).status).toBe(403);
  });
  it.each(['SUPER_ADMIN', 'ADMIN_ASSIST', 'RIDER', 'CUSTOMER'])('%s does not reach the restaurant routes', async (role) => {
    as(role);
    for (const r of restaurantRoutes) expect((await r()).status).toBe(403);
    expect(h.dashboard).not.toHaveBeenCalled();
  });
  it('an admin who only works in the kitchen of this restaurant is refused', async () => {
    as('ADMIN');
    h.rows['restaurantUser.findMany'] = [{ restaurantId: 'mine', role: 'KITCHEN', restaurant: { ...mine, ownerUserId: 'u2' } }];
    for (const r of restaurantRoutes) expect((await r()).status).toBeGreaterThanOrEqual(403);
    expect(h.dashboard).not.toHaveBeenCalled();
  });
});

describe('what is sent', () => {
  it('Flavrly PG: this restaurant only, no ids of people, a known list only', async () => {
    asOwner();
    const r = await askPg('?q=abc&bucket=toString&restaurantId=other');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(h.dashboard).toHaveBeenCalledWith('mine', { q: 'abc', bucket: undefined });
    const text = await r.text();
    expect(text).not.toMatch(/never|requestedById|approvedById|"u[123]"/);
    expect(JSON.parse(text).refunds).toEqual([{ refundId: 'r1', amountPaise: 100, mine: true, approved: false }, { refundId: 'r2', amountPaise: 100, mine: false, approved: true }]);
  });
  it('UPI: only the two UPI IDs of the saved settings', async () => {
    asOwner();
    h.rows['youpiFeatureRequest.findUnique'] = { status: 'APPROVED' };
    h.config.mockResolvedValue({ receivingVpa: 'x@bank', apiKey: 'never' });
    const r = await upi();
    expect(h.config).toHaveBeenCalledWith('mine', 'YOUPI');
    expect(await r.json()).toEqual({ status: 'APPROVED', receivingVpa: 'x@bank', pendingVpa: '' });
  });
  it('UPI: the settings are not read before the approval', async () => {
    asOwner();
    expect(await (await upi()).json()).toEqual({ status: 'NONE', receivingVpa: '', pendingVpa: '' });
    expect(h.config).not.toHaveBeenCalled();
  });
  it('activity: the changes of this restaurant as sentences', async () => {
    asOwner();
    h.rows['auditLog.findMany'] = [{ id: 'l1', action: 'menu.item.updated', entity: 'MenuItem', entityId: 'm', createdAt: new Date(), before: null, after: { a: 1 }, actorUserId: 'u1', actor: null, metadata: null }];
    const d = await (await activity()).json();
    expect(JSON.stringify(h.calls.find((c) => c.model === 'auditLog')!.args.where)).toContain('mine');
    expect(d.rows[0]).toMatchObject({ id: 'l1', action: 'menu.item.updated' });
    expect(typeof d.rows[0].text).toBe('string');
    expect(d.rows[0]).not.toHaveProperty('after');
  });
  it('reports: no figures without a branch, and the rest survives when dispatch figures fail', async () => {
    asOwner();
    expect(await (await reports()).json()).toMatchObject({ restaurantName: 'Mine', figures: null, dispatch: null });
    h.rows['branch.findFirst'] = { id: 'b1' };
    expect(await (await reports()).json()).toMatchObject({ figures: { best: [{ name: 'Dal', qty: 3 }] }, dispatch: null });
  });
  it('QR codes and analytics for a super admin', async () => {
    as('SUPER_ADMIN');
    expect(await (await qr()).json()).toEqual({ totals: { scans: 0, active: 0, missing: 0 }, restaurants: [] });
    expect((await analytics()).status).toBe(200);
  });
});
