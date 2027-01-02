/** The staff app's platform routes: who gets in, what is sent, and pausing a branch. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  calls: [] as { model: string; op: string; args: any }[],
  rows: {} as Record<string, any>,
  audit: vi.fn(),
  pause: vi.fn(),
  unpause: vi.fn(),
}));
vi.mock('@/server/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }));
vi.mock('@/server/audit', () => ({ audit: h.audit }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/onboarding', () => ({ getReadiness: async () => ({ checks: [] }) }));
vi.mock('@/server/branch-pause', () => ({
  isPaused: async () => h.rows.pause ?? { paused: false },
  branchOrdering: async (b: { isActive: boolean }) => (b.isActive ? { open: true } : { open: false, paused: !!h.rows.pause?.paused, message: '' }),
  pauseBranch: h.pause,
  unpauseBranch: h.unpause,
}));
vi.mock('@/server/db', () => ({
  prisma: new Proxy({}, {
    get: (_t, model: string) => new Proxy({}, {
      get: (_m, op: string) => async (args: any) => {
        h.calls.push({ model, op, args });
        if (`${model}.${op}` in h.rows) return h.rows[`${model}.${op}`];
        if (op === 'findMany' || op === 'groupBy') return [];
        if (op === 'count') return 0;
        return op === 'aggregate' ? { _sum: {}, _count: 0 } : null;
      },
    }),
  }),
}));

import { GET as dashboard } from '@/app/api/app/admin/platform/dashboard/route';
import { GET as liveOps } from '@/app/api/app/admin/platform/live-ops/route';
import { GET as orders } from '@/app/api/app/admin/platform/orders/route';
import { GET as refund } from '@/app/api/app/admin/platform/orders/[id]/refund/route';
import { GET as approvals } from '@/app/api/app/admin/platform/approvals/route';
import { GET as restaurants } from '@/app/api/app/admin/platform/restaurants/route';
import { GET as restaurant } from '@/app/api/app/admin/platform/restaurants/[id]/route';
import { DELETE as resume, POST as pause } from '@/app/api/app/admin/platform/restaurants/[id]/branches/[branchId]/pause/route';
import { approvalChanges } from '@/server/platform-approvals';

const ctx = { params: Promise.resolve({ id: 'x1', branchId: 'b1' }) };
const req = (path = '', body?: unknown) =>
  new Request(`http://x/api${path}`, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) }) as any;
const as = (role: string | null) => { h.user = role ? { id: 'u1', role } : null; };
const find = (model: string, op: string) => h.calls.find((c) => c.model === model && c.op === op)?.args;

beforeEach(() => {
  h.calls.length = 0;
  h.rows = {};
  as('SUPER_ADMIN');
  for (const f of [h.audit, h.pause, h.unpause]) f.mockReset();
});

const STAFF = ['SUPER_ADMIN', 'ADMIN_ASSIST', 'DEVELOPER', 'QA', 'GUEST'];
const routes: [string, () => Promise<Response>, string[]][] = [
  ['dashboard', () => dashboard(), STAFF],
  ['live-ops', () => liveOps(), ['SUPER_ADMIN', 'ADMIN_ASSIST']],
  ['orders', () => orders(req('?take=30')), ['SUPER_ADMIN', 'ADMIN_ASSIST']],
  ['approvals', () => approvals(), ['SUPER_ADMIN', 'ADMIN_ASSIST']],
  ['restaurants', () => restaurants(req()), STAFF],
  ['restaurant', () => restaurant(req(), ctx), ['SUPER_ADMIN', 'ADMIN_ASSIST']],
  ['refund', () => refund(req(), ctx), ['SUPER_ADMIN']],
  ['pause', () => pause(req('', { minutes: 15, reason: 'Too busy' }), ctx), ['SUPER_ADMIN']],
  ['resume', () => resume(req(), ctx), ['SUPER_ADMIN']],
];

describe('who gets in', () => {
  for (const [name, call, allowed] of routes) {
    it(`${name}: ${allowed.join(', ')} only`, async () => {
      as(null);
      expect((await call()).status).toBe(401);
      for (const role of [...STAFF, 'ADMIN', 'KITCHEN', 'CUSTOMER', 'RIDER']) {
        as(role);
        h.calls.length = 0;
        const { status } = await call();
        if (allowed.includes(role)) expect([200, 404], role).toContain(status);
        else {
          expect(status, role).toBe(403);
          expect(h.calls, role).toEqual([]);
        }
      }
    });
  }
});

it('answers are never cached', async () => {
  for (const call of [dashboard, liveOps, approvals]) expect((await call()).headers.get('cache-control')).toBe('no-store');
});

describe('dashboard', () => {
  it('keeps money, orders and riders from a guest', async () => {
    as('GUEST');
    const d = await (await dashboard()).json();
    expect(d).toMatchObject({ gmvThis: null, gmvLifetime: null, dailyGmv: null, topRiderRows: [], latestOrders: [], canSeeMoney: false });
    expect(find('order', 'aggregate')).toBeUndefined();
  });
  it('sends only the shown columns of the latest orders', async () => {
    h.rows['order.findMany'] = [{ id: 'o1', code: 'C1', status: 'READY', total: 90, placedAt: new Date(), paymentMethod: 'COD', fulfillmentType: 'PICKUP', deliveryOtp: '1234', customer: { name: 'Asha', phone: null }, branch: { restaurant: { name: 'R', logoUrl: null } } }];
    const d = await (await dashboard()).json();
    expect(d.latestOrders[0]).toMatchObject({ code: 'C1', restaurant: 'R', customer: 'Asha' });
    expect(JSON.stringify(d)).not.toContain('1234');
  });
});

it('live-ops: an SOS comes with the rider to call, without the record of past alerts', async () => {
  h.rows['sosAlert.findMany'] = [{ id: 's1', riderId: 'r1', note: null, triggeredAt: new Date(), channelOutcomes: { sms: 'x' }, rider: { id: 'r1', user: { name: 'Ravi', phone: '000' } } }];
  const d = await (await liveOps()).json();
  expect(d.sos).toEqual([expect.objectContaining({ name: 'Ravi', phone: '000' })]);
  expect(d.sos[0]).not.toHaveProperty('channelOutcomes');
  expect(d.counts).toMatchObject({ critical: 0, paymentFailedToday: 0, pausedBranches: 0 });
});

describe('orders', () => {
  const list = () => h.calls.find((c) => c.model === 'order' && c.op === 'findMany' && c.args.take !== 500)!.args;
  it('filters by state, type and one India day', async () => {
    await orders(req('?status=CANCELLED&type=PICKUP&day=2027-01-01&payment=COD&restaurantId=r9'));
    expect(list().where).toMatchObject({ fulfillmentType: 'PICKUP', paymentMethod: 'COD', branch: { restaurantId: 'r9' } });
    expect(list().where.status.in).toContain('CANCELLED_BY_ADMIN');
    expect(list().where.placedAt).toEqual({ gte: new Date('2026-12-31T18:30:00Z'), lte: new Date('2027-01-01T18:29:59.999Z') });
  });
  it('ignores unknown filters and caps the list', async () => {
    await orders(req('?status=NOPE&type=NOPE&day=soon&take=99999'));
    expect(list().take).toBe(300);
    expect(list().where).toEqual({ placedAt: { gte: expect.any(Date) } });
  });
});

describe('approvals', () => {
  const row = { id: 'a1', action: 'restaurant.suspend', capability: 'restaurants:write', status: 'PENDING', summary: 'Suspend', resourceType: 'Restaurant', resourceId: 'r1', payload: { secret: 1 }, requestedBy: { name: 'Asha' }, reviewedBy: null, createdAt: new Date(), reviewedAt: null };
  it('an assistant gets their own requests only, and may not decide', async () => {
    as('ADMIN_ASSIST');
    expect((await (await approvals()).json()).reviewer).toBe(false);
    expect(find('approvalRequest', 'findMany').where).toEqual({ requestedById: 'u1' });
  });
  it('a reviewer sees what would change', async () => {
    h.rows['approvalRequest.findMany'] = [row];
    h.rows['restaurant.findMany'] = [{ id: 'r1', status: 'ACTIVE', deletedAt: null, slug: 'abc' }];
    const d = await (await approvals()).json();
    expect(d.reviewer).toBe(true);
    expect(d.requests[0].changes[0]).toEqual({ label: 'Restaurant', from: 'Active', to: 'Suspended' });
    expect(d.requests[0]).not.toHaveProperty('payload');
  });
  it('says nothing about a restaurant that is gone or an unknown action', () => {
    expect(approvalChanges('restaurant.suspend', undefined)).toEqual([]);
    expect(approvalChanges('other', { status: 'ACTIVE', deletedAt: null, slug: 'a' })).toEqual([]);
  });
});

it('refund: a cash order goes to the wallet, up to what is left', async () => {
  h.rows['order.findUnique'] = { id: 'o1', code: 'C1', branch: { restaurant: { name: 'R' } }, status: 'DELIVERED', total: 200, walletApplied: 0, paymentMethod: 'COD', codCollection: null, payments: [], refunds: [{ amount: 50, status: 'COMPLETED', paymentId: null }] };
  expect(await (await refund(req(), ctx)).json()).toMatchObject({ remaining: 150, alreadyRefunded: 50, preselected: 'WALLET', blocked: null, destinations: [{ id: 'WALLET' }] });
  h.rows['order.findUnique'].status = 'PREPARING';
  expect((await (await refund(req(), ctx)).json()).blocked).toMatch(/current stage/);
});

describe('pausing a branch', () => {
  const body = { minutes: 30, reason: 'Kitchen fire' };
  it('only looks for the branch inside the named restaurant', async () => {
    expect((await pause(req('', body), ctx)).status).toBe(404);
    expect(find('branch', 'findFirst').where).toEqual({ id: 'b1', restaurantId: 'x1' });
    expect(h.pause).not.toHaveBeenCalled();
  });
  it('pauses with a reason and writes it down', async () => {
    h.rows['branch.findFirst'] = { id: 'b1', isActive: true };
    expect((await pause(req('', { minutes: 30 }), ctx)).status).toBe(400);
    expect((await pause(req('', { ...body, minutes: 7 }), ctx)).status).toBe(400);
    expect(h.pause).not.toHaveBeenCalled();
    expect((await pause(req('', body), ctx)).status).toBe(200);
    expect(h.pause).toHaveBeenCalledWith('b1', 30, 'Kitchen fire');
    expect(h.audit).toHaveBeenCalledWith('restaurant.settings.update', expect.objectContaining({ actorId: 'u1', entityId: 'b1', after: { paused: true, ...body } }));
  });
  it('leaves a branch alone that its restaurant switched off', async () => {
    h.rows['branch.findFirst'] = { id: 'b1', isActive: false };
    expect((await pause(req('', body), ctx)).status).toBe(409);
    expect((await resume(req(), ctx)).status).toBe(409);
    expect(h.pause).not.toHaveBeenCalled();
    expect(h.unpause).not.toHaveBeenCalled();
  });
  it('ends a pause', async () => {
    h.rows['branch.findFirst'] = { id: 'b1', isActive: false };
    h.rows.pause = { paused: true };
    expect((await resume(req(), ctx)).status).toBe(200);
    expect(h.unpause).toHaveBeenCalledWith('b1');
  });
});
