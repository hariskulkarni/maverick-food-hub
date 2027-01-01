/**
 * The live map's rider panel: platform staff see any rider, a restaurant ADMIN only the job a rider
 * is doing for them now. The fake database applies the `where` it is given, so a filter that is
 * dropped from the query fails here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  user: null as { id: string; role: string } | null,
  access: [] as { role: string; restaurant: { id: string; status: string } }[],
  jobs: [] as any[],
  pings: [] as any[],
  audits: [] as any[],
}));

vi.mock('@/server/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }));
vi.mock('@/server/audit', () => ({ audit: async (action: string, o: any) => { h.audits.push([action, o.actorId, o.entityId]); } }));
vi.mock('@/server/tenancy', () => ({ accessibleSet: async () => new Map(h.access.map((a) => [a.restaurant.id, a])) }));
vi.mock('@/server/db', () => {
  const rank: Record<string, number> = { PENDING: 0, ACCEPTED: 1, PICKED_UP: 2 };
  const find = ({ where }: any) => h.jobs
    .filter((j) => j.riderId === where.riderId && where.status.in.includes(j.status))
    .filter((j) => !where.order || where.order.branch.restaurantId.in.includes(j.order.branch.restaurant.id));
  return {
    prisma: {
      riderAssignment: {
        findFirst: async (q: any) => find(q)[0] ?? null,
        findMany: async (q: any) => find(q).sort((a, b) => rank[b.status] - rank[a.status]),
      },
      deliveryLocationPing: {
        findMany: async ({ where }: any) => h.pings.filter((p) =>
          p.riderId === where.riderId
          && (!where.createdAt || p.createdAt >= where.createdAt.gte)
          && (!where.OR || where.OR.some((o: any) => o.orderId === p.orderId))),
      },
    },
  };
});

import { GET as activeOrder } from '@/app/api/platform/riders/[id]/active-order/route';
import { GET as recentPings } from '@/app/api/platform/riders/[id]/recent-pings/route';
import { riderViewer } from '@/server/rider-view';
import { prisma } from '@/server/db';

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const order = (id = 'r1') => activeOrder({} as any, params(id));
const pings = (id = 'r1') => recentPings({ url: 'http://x/?limit=50' } as any, params(id));
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute));
const job = (orderId: string, restaurantId: string, over: object = {}) => ({
  id: `job-${orderId}`, riderId: 'r1', orderId, status: 'ACCEPTED', acceptedAt: at(10),
  order: { id: orderId, status: 'OUT_FOR_DELIVERY', branch: { restaurant: { id: restaurantId } } }, ...over,
});
const member = (id: string, role = 'ADMIN', status = 'ACTIVE') => ({ role, restaurant: { id, status } });
const ids = async (res: Response) => (await res.json()).map((p: any) => p.id);

beforeEach(() => {
  h.user = { id: 'u1', role: 'ADMIN' };
  h.access = [member('mine')];
  h.jobs = [job('theirs-1', 'other'), job('mine-1', 'mine')];
  h.pings = [
    { id: 'before', riderId: 'r1', orderId: null, createdAt: at(5) },
    { id: 'own', riderId: 'r1', orderId: 'mine-1', createdAt: at(11) },
    { id: 'untagged', riderId: 'r1', orderId: null, createdAt: at(12) },
    { id: 'for-another', riderId: 'r1', orderId: 'theirs-1', createdAt: at(13) },
  ];
});

async function refused(status: number, id = 'r1') {
  for (const res of [await order(id), await pings(id)]) expect(res.status).toBe(status);
}

describe('restaurant admin', () => {
  it('sees only the order the rider is carrying for them', async () => {
    const res = await order();
    expect(res.status).toBe(200);
    expect((await res.json()).orderId).toBe('mine-1');
  });

  it('sees only points since that job was accepted, none logged for another order', async () => {
    h.audits = [];
    expect(await ids(await pings())).toEqual(['own', 'untagged']);
    expect(h.audits).toEqual([['rider.trail.view', 'u1', 'r1']]);
  });

  it('sees no points while the job is only offered', async () => {
    h.jobs = [job('mine-1', 'mine', { status: 'PENDING', acceptedAt: null })];
    expect((await order()).status).toBe(200);
    expect(await ids(await pings())).toEqual([]);
  });

  it('never asks for the hand-over codes or the whole order', async () => {
    const spy = vi.spyOn(prisma.riderAssignment, 'findMany');
    await riderViewer('r1');
    const q = spy.mock.calls[0][0] as any;
    expect(q.include).toBeUndefined();
    expect(Object.keys(q.select.order.select).sort()).toEqual(['address', 'branch', 'code', 'customer', 'id', 'status']);
    spy.mockRestore();
  });

  it('gets the same 404 for a rider who is not theirs, is finished, or does not exist', async () => {
    const answers = new Set<string>();
    const collect = async (id = 'r1') => {
      for (const res of [await order(id), await pings(id)]) answers.add(`${res.status} ${await res.text()}`);
    };
    await collect('nobody');
    h.jobs = [job('theirs-1', 'other')];
    await collect();
    h.jobs = [job('mine-1', 'mine', { status: 'DELIVERED' })];
    await collect();
    h.jobs = [job('mine-1', 'mine', { order: { id: 'mine-1', status: 'CANCELLED', branch: { restaurant: { id: 'mine' } } } })];
    await collect();
    expect([...answers]).toEqual([`404 ${JSON.stringify({ error: 'Rider not found.', reason: 'not_found' })}`]);
  });

  it('is refused for a restaurant where they only have a kitchen login', async () => {
    h.access = [member('elsewhere'), member('mine', 'KITCHEN')];
    await refused(404);
  });

  it('is refused until their restaurant is approved', async () => {
    h.access = [member('mine', 'ADMIN', 'PENDING')];
    await refused(403);
  });
});

describe('everyone else', () => {
  it('signed out: 401', async () => { h.user = null; await refused(401); });
  it('kitchen: 403', async () => {
    h.user = { id: 'k', role: 'KITCHEN' };
    h.access = [member('mine', 'KITCHEN')];
    await refused(403);
  });
  it.each(['CUSTOMER', 'RIDER', 'QA', 'DEVELOPER'])('%s: 403, whatever they are a member of', async (role) => {
    h.user = { id: 'x', role };
    await refused(403);
  });
});

describe('platform staff (ops:read) are unchanged', () => {
  beforeEach(() => { h.user = { id: 's', role: 'SUPER_ADMIN' }; h.access = []; });

  it('see any rider, with every point', async () => {
    expect((await (await order()).json()).orderId).toBe('theirs-1');
    expect(await ids(await pings())).toEqual(['before', 'own', 'untagged', 'for-another']);
  });

  it('get null, not 404, for an idle rider', async () => {
    h.jobs = [];
    const res = await order();
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });
});
