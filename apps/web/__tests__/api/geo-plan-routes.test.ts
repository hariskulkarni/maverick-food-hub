/** Who may ask for a route, a stop order or an area, and for whose orders. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ session: null as any, restaurant: { id: 'mine' } as any, rows: [] as any[], engine: vi.fn() }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => h.session, riderForbidden: async () => new Response('Forbidden', { status: 403 }) }));
vi.mock('@/server/tenancy', () => ({
  requireRestaurant: async () => { if (!h.restaurant) throw new Response('No restaurant for this user', { status: 404 }); return h.restaurant; },
  tenantAdminOrError: async () => (h.session.user.role === 'ADMIN' ? h.restaurant : new Response('no', { status: 403 }))
}));
vi.mock('@/server/geo/engine', async (real) => ({ ...(await real<object>()), engineReach: h.engine }));
vi.mock('@/server/db', () => ({
  prisma: {
    riderProfile: { findUnique: async ({ where }: any) => ({ id: `profile-${where.userId}` }) },
    branch: { findUnique: async ({ where }: any) => (where.id === 'none' ? null : { restaurantId: where.id === 'b1' ? 'mine' : 'theirs', latitude: 16.3, longitude: 80.44 }) },
    riderAssignment: {
      findFirst: async ({ where }: any) => h.rows.find((r) => r.id === where.id && r.riderId === where.riderId && where.status.in.includes(r.status)) ?? null,
      findMany: async ({ where }: any) => h.rows.filter((r) => r.riderId === where.riderId && where.OR.some((o: any) => (o.status.in ?? [o.status]).includes(r.status) && (!o.id || o.id === r.id)))
    }
  }
}));

import { POST as route } from '@/app/api/geo/route/route';
import { POST as reach } from '@/app/api/geo/reach/route';
import { POST as riderRoute } from '@/app/api/rider/route/route';
import { POST as riderStops } from '@/app/api/rider/stops/route';

const as = (role: string | null, id = `u-${role}`) => { h.session = role && { user: { id, role } }; };
const post = (handler: typeof route, body: unknown) => handler(new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) }));
const here = { lat: 16.31, lng: 80.43 };
const points = [{ lat: 16.3, lng: 80.44 }, { lat: 16.31, lng: 80.43 }];
const row = (id: string, riderId: string, status: string) => ({
  id, riderId, status,
  order: {
    code: `ORD-${id}`,
    address: { line1: 'Door 1', city: 'Guntur', latitude: 16.32, longitude: 80.45 },
    branch: { name: 'Main', latitude: 16.3, longitude: 80.44, restaurant: { name: 'Kitchen' } }
  }
});

beforeEach(() => {
  vi.stubEnv('VALHALLA_URL', '');
  h.restaurant = { id: 'mine' };
  h.rows = [row('a1', 'profile-r1', 'ACCEPTED'), row('a2', 'profile-r1', 'PICKED_UP'), row('a3', 'profile-r1', 'PENDING'), row('b1', 'profile-r2', 'ACCEPTED'), row('old', 'profile-r1', 'DELIVERED')];
  h.engine.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/geo/route', () => {
  it('is for riders, restaurant staff and platform operations', async () => {
    as(null);
    expect((await post(route, { points })).status).toBe(401);
    for (const role of ['CUSTOMER', 'GUEST']) { as(role); expect((await post(route, { points })).status, role).toBe(403); }
    for (const role of ['RIDER', 'ADMIN', 'KITCHEN', 'SUPER_ADMIN']) { as(role); expect((await post(route, { points })).status, role).toBe(200); }
    h.restaurant = null;
    as('ADMIN');
    expect((await post(route, { points })).status).toBe(404);
  });
  it('takes 2 to 10 places in India and nothing else', async () => {
    as('RIDER', 'checks');
    const p = points[0]!;
    for (const bad of [null, {}, { points: [p] }, { points: Array(11).fill(p) }, { points: [p, { lat: 51.5, lng: -0.1 }] }, { points: [p, { lat: '16', lng: 80 }] }])
      expect((await post(route, bad)).status).toBe(400);
    const res = await post(route, { points });
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toMatchObject({ source: 'estimate', destination: points[1] });
  });
  it('has a limit for each person', async () => {
    as('RIDER', 'busy');
    let n = 0;
    while (n < 200 && (await post(route, { points })).status !== 429) n++;
    expect(n).toBe(60);
  });
});

describe('POST /api/rider/route', () => {
  it('goes to the restaurant first, then to the door', async () => {
    as('RIDER', 'r1');
    expect((await (await post(riderRoute, { assignmentId: 'a1', ...here })).json()).destination).toEqual({ lat: 16.3, lng: 80.44, label: 'Kitchen, Main' });
    expect((await (await post(riderRoute, { assignmentId: 'a2', ...here })).json()).destination).toEqual({ lat: 16.32, lng: 80.45, label: 'Door 1, Guntur' });
  });
  it('before pickup also gives the way on to the customer', async () => {
    as('RIDER', 'r1');
    const before = await (await post(riderRoute, { assignmentId: 'a1', ...here })).json();
    expect(before.onward.routes[0].distanceKm).toBeGreaterThan(0);
    expect(before.onward.destination).not.toEqual(before.destination);
    expect(await (await post(riderRoute, { assignmentId: 'a2', ...here })).json()).not.toHaveProperty('onward');
  });
  it('hides orders of another rider and finished ones', async () => {
    as('RIDER', 'r1');
    for (const id of ['b1', 'old', 'nope']) expect((await post(riderRoute, { assignmentId: id, ...here })).status, id).toBe(404);
    for (const role of [null, 'CUSTOMER', 'KITCHEN', 'ADMIN']) { as(role, 'r1'); expect((await post(riderRoute, { assignmentId: 'a1', ...here })).status).toBe(403); }
  });
  it('needs a place', async () => {
    as('RIDER', 'r1');
    for (const bad of [null, { assignmentId: 'a1' }, here, { assignmentId: '', ...here }, { assignmentId: 'a1', lat: '', lng: '' }, { assignmentId: 'a1', lat: 0, lng: 0 }])
      expect((await post(riderRoute, bad)).status, JSON.stringify(bad)).toBe(400);
    for (const bad of [null, {}, { lat: 0, lng: 0 }]) expect((await post(riderStops, bad)).status, JSON.stringify(bad)).toBe(400);
  });
});

describe('POST /api/rider/stops', () => {
  it('plans only this rider\'s accepted orders', async () => {
    as('RIDER', 'r1');
    const plan = await (await post(riderStops, here)).json();
    expect(new Set(plan.stops.map((s: any) => s.assignmentId))).toEqual(new Set(['a1', 'a2']));
    const own = plan.stops.filter((s: any) => s.assignmentId === 'a1').map((s: any) => s.type);
    expect(own).toEqual(['pickup', 'drop']);
    expect(Object.keys(plan.stops[0]).sort()).toEqual(['assignmentId', 'etaMin', 'label', 'lat', 'lng', 'orderNumber', 'type']);
    as('CUSTOMER');
    expect((await post(riderStops, here)).status).toBe(403);
  });
});

describe('POST /api/geo/reach', () => {
  it('is for the admin of that branch and platform operations', async () => {
    const ask = (branchId: string) => post(reach, { branchId, minutes: 15 }).then((r) => r.status);
    as(null); expect(await ask('b1')).toBe(401);
    for (const role of ['CUSTOMER', 'RIDER', 'KITCHEN', 'GUEST']) { as(role); expect(await ask('b1'), role).toBe(403); }
    as('ADMIN'); expect(await ask('b1')).toBe(200); expect(await ask('b2')).toBe(404); expect(await ask('none')).toBe(404);
    as('SUPER_ADMIN'); expect(await ask('b2')).toBe(200);
    expect((await post(reach, { branchId: 'b1', minutes: 500 })).status).toBe(400);
  });
  it('gives an area only from real roads', async () => {
    as('ADMIN');
    expect(await (await post(reach, { branchId: 'b1', minutes: 15 })).json()).toEqual({ enabled: false, area: null });
    vi.stubEnv('VALHALLA_URL', 'http://127.0.0.1:8002');
    const geometry = { type: 'Polygon', coordinates: [] };
    h.engine.mockResolvedValueOnce(geometry);
    expect(await (await post(reach, { branchId: 'b1', minutes: 15 })).json()).toEqual({ enabled: true, area: { type: 'Feature', properties: { minutes: 15 }, geometry } });
    h.engine.mockRejectedValueOnce(new Error('slow'));
    expect((await post(reach, { branchId: 'b1', minutes: 15 })).status).toBe(503);
  });
});
