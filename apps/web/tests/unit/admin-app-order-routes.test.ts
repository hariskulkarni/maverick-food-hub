/** The app's own GET routes for the restaurant's day: who is refused, what is narrowed, and nothing more than the page shows. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  gate: null as unknown, scope: null as unknown,
  detail: vi.fn(), numbers: vi.fn(), details: vi.fn(), setup: vi.fn(), late: vi.fn(async (_ids: string[]) => 2),
  branches: [{ id: 'b1', name: 'Main', state: 'open', label: 'Open', paused: false, reason: null, until: null, customerSees: null }],
}));
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: async () => m.gate, accessibleOrderScope: async () => m.scope }));
vi.mock('@/server/branch-status', () => ({ branchControls: async () => m.branches }));
vi.mock('@/server/group-scope', () => ({ resolveGroupReport: async () => ({ rollup: false, branchIds: ['b1', 'b9'], ctx: {} }) }));
vi.mock('@/server/admin-dashboard', () => ({ dashboardNumbers: m.numbers, dashboardDetails: m.details, dashboardSetup: m.setup, lateOrders: m.late, branchesWithoutDelivery: async () => [] }));
vi.mock('@/server/admin-order-detail', () => ({ loadAdminOrderDetail: m.detail }));
vi.mock('@/server/dispatch/prep', () => ({ withPrepSuggestion: async (x: unknown[]) => x }));

import { NextRequest } from 'next/server';
import { GET as home } from '@/app/api/app/admin/home/route';
import { GET as homeMore } from '@/app/api/app/admin/home/more/route';
import { GET as around } from '@/app/api/app/admin/orders/route';
import { GET as detail } from '@/app/api/app/admin/orders/[id]/route';

const getHome = (q = '') => home(new NextRequest(`http://localhost/api/app/admin/home${q}`));
const getMore = (q = '') => homeMore(new NextRequest(`http://localhost/api/app/admin/home/more${q}`));
const getOrder = (id = 'o1') => detail(new NextRequest('http://localhost/x'), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  m.gate = { id: 'r1', name: 'Spice' };
  m.scope = { branchIds: ['b1'], groupChannel: 'group:r1:orders', labelByBranchId: { b1: { restaurantId: 'r1', restaurantName: 'Spice', branchName: 'Main' } } };
  m.numbers.mockResolvedValue({ kpi: { todayOrders: 3, todayRevenue: 900, pending: 1, activeDeliveries: 0 }, sales: [], ci: { avgOrderValue: 300, customers: 7 }, breakdown: [] });
});

describe('app routes of the restaurant', () => {
  it('pass on the refusal of the gate and load nothing', async () => {
    for (const status of [401, 403]) {
      m.gate = Response.json({ error: 'no' }, { status });
      for (const call of [getHome, getMore, around, getOrder]) expect((await call()).status).toBe(status);
    }
    expect(m.numbers).not.toHaveBeenCalled();
    expect(m.detail).not.toHaveBeenCalled();
    expect(m.details).not.toHaveBeenCalled();
  });

  it('home: the dashboard figures, for all branches or one of its own', async () => {
    const r = await getHome();
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toMatchObject({ restaurantName: 'Spice', kpi: { todayOrders: 3, late: 2, avgOrderValue: 300 }, branches: [{ id: 'b1' }] });
    expect(m.late).toHaveBeenLastCalledWith(['b1', 'b9']);
    await getHome('?branchId=b1');
    expect(m.numbers).toHaveBeenLastCalledWith(expect.anything(), 'b1');
    expect(m.late).toHaveBeenLastCalledWith(['b1']);
    m.numbers.mockClear();
    expect((await getHome('?branchId=other')).status).toBe(404);
    expect(m.numbers).not.toHaveBeenCalled();
  });

  it('home, lower half: changes as sentences without the audit record, and the checklist only while it is shown', async () => {
    const at = '2027-01-01T10:00:00.000Z';
    m.details.mockResolvedValue({ sellers: [{ name: 'Dosa', qty: 4 }], peak: [], mix: [], recentActivity: [{ id: 'a1', action: 'menu.price.change', actorId: 'SECRET', ip: 'SECRET', before: { price: 'SECRET' }, after: {}, entityId: 'SECRET', createdAt: at }] });
    const onboarding = {
      progress: { percent: 40, completedAt: null, dismissedAt: null, started: true, drafts: { legal: 'SECRET' }, steps: { menu: 'done', staff: 'skipped' } },
      readiness: { checks: [{ key: 'hours', label: 'Opening hours set', detail: 'Add a branch first.', step: 'branches', required: true, ok: false }, { key: 'logo', required: false, ok: false, step: 'profile' }] },
    };
    m.setup.mockResolvedValue({ onboarding, showChecklist: true });
    const r = await getMore('?branchId=b1');
    expect(r.headers.get('cache-control')).toBe('no-store');
    const text = await r.text();
    expect(text).not.toContain('SECRET');
    const body = JSON.parse(text);
    expect(body.changes).toEqual([{ id: 'a1', text: 'Your team changed a price', at }]);
    expect(body.setup).toMatchObject({ complete: false, percent: 40, failing: [{ key: 'hours' }] });
    const left = body.setup.remaining.map((s: { key: string }) => s.key);
    expect(left).toContain('staff');
    for (const key of ['menu', 'branches', 'golive']) expect(left).not.toContain(key);
    expect(m.details).toHaveBeenLastCalledWith(expect.anything(), 'r1', 'b1');

    m.setup.mockResolvedValue({ onboarding, showChecklist: false });
    expect((await (await getMore()).json()).setup).toBeNull();
    m.setup.mockResolvedValue({ onboarding: { ...onboarding, progress: { ...onboarding.progress, dismissedAt: at } }, showChecklist: true });
    expect((await (await getMore()).json()).setup).toBeNull();
    m.details.mockClear();
    expect((await getMore('?branchId=other')).status).toBe(404);
    expect(m.details).not.toHaveBeenCalled();
  });

  it('board: the live channel, its branches and the pauses', async () => {
    const r = await around();
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({
      channel: 'group:r1:orders', places: [{ branchId: 'b1', restaurantId: 'r1', restaurantName: 'Spice', branchName: 'Main' }], branches: m.branches,
    });
  });

  it('order: searched only in the own branches; another restaurant’s order is unknown', async () => {
    m.detail.mockResolvedValue(null);
    expect((await getOrder('foreign')).status).toBe(404);
    expect(m.detail).toHaveBeenCalledWith('foreign', ['b1']);
    m.scope = null;
    expect((await getOrder()).status).toBe(404);
  });

  it('order: no delivery code, account data, map place or gateway reference', async () => {
    m.detail.mockResolvedValue({
      order: {
        id: 'o1', code: 'ORD-1', branchId: 'b1', status: 'READY', source: 'PHONE', fulfillmentType: 'DELIVERY', deliveryOtp: 'SECRET', clientRequestId: 'SECRET',
        customerId: 'SECRET', customer: { id: 'SECRET', name: 'SECRET', phone: '000' }, phoneOrder: { callerName: 'Ravi' },
        address: { line1: '1 Road', city: 'Guntur', postalCode: '522001', latitude: 'SECRET', longitude: 'SECRET' },
        payments: [{ status: 'CAPTURED', method: 'RAZORPAY', providerRef: 'SECRET' }],
        items: [{ id: 'i1', name: 'Dosa', quantity: 2, unitPrice: '50', menuItemId: 'SECRET' }],
        assignment: { status: 'ACCEPTED', earningsAmt: 'SECRET', rider: { id: 'rd1', vehicleNumber: 'AP1', currentLat: 'SECRET', user: { id: 'SECRET', name: 'Kiran', phone: 'SECRET' } } },
        statusEvents: [{ status: 'READY', createdAt: '2027-01-01T10:00:00Z', actorId: 'SECRET' }],
        reservation: null, branch: { restaurantId: 'SECRET' },
      },
      feedback: { foodRating: 4, overallRating: 5, issueTags: [], comment: null, imageUrl: null, deliveryRating: 'SECRET' },
    });
    const r = await getOrder();
    expect(r.headers.get('cache-control')).toBe('no-store');
    const text = await r.text();
    expect(text).not.toContain('SECRET');
    expect(JSON.parse(text)).toMatchObject({
      customer: { name: 'Ravi', phone: '000' }, assignment: { status: 'ACCEPTED', rider: { id: 'rd1', user: { name: 'Kiran' } } },
      items: [{ name: 'Dosa', quantity: 2 }], feedback: { foodRating: 4 }, _label: { branchName: 'Main' },
    });
  });
});
