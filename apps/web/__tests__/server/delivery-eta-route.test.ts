/**
 * H3 — the delivery ETA route must require a session. A null session previously
 * skipped the CUSTOMER ownership check and leaked live ETA to anyone.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let session: any;
let order: any;

vi.mock('@/server/auth', () => ({ auth: async () => session }));
let jobs: any[] = [];
let prep: any = null;
const road = vi.hoisted(() => ({ matrix: vi.fn(), routes: vi.fn() }));
vi.mock('@/server/geo/engine', () => ({ engineConfigured: () => true, engineMatrix: road.matrix, engineRoutes: road.routes }));
vi.mock('@/server/db', () => ({
  prisma: {
    order: { findUnique: async () => order },
    riderAssignment: { findMany: async () => jobs },
    orderDispatchPlan: { findUnique: async () => prep }
  }
}));
vi.mock('@/server/tenancy', () => ({ userCanAccessRestaurant: async (_u: string, r: string) => r === 'mine' }));
vi.mock('@/lib/utils', () => ({ haversineKm: () => 1, clampTwo: (n: number) => n }));

import { GET } from '@/app/api/delivery/eta/[orderId]/route';

let n = 0;
const get = (id = `o${++n}`) => { order.id = id; return GET({} as any, { params: Promise.resolve({ orderId: id }) }); };

beforeEach(() => {
  session = { user: { id: 'cust1', role: 'CUSTOMER' } };
  order = { id: 'o1', customerId: 'cust1', status: 'OUT_FOR_DELIVERY', address: null, branch: null, assignment: null, placedAt: new Date() };
});

describe('H3: delivery ETA auth', () => {
  it('401 for an unauthenticated caller', async () => {
    session = null;
    expect((await get()).status).toBe(401);
  });
  it('403 for a customer who does not own the order', async () => {
    session = { user: { id: 'other', role: 'CUSTOMER' } };
    expect((await get()).status).toBe(403);
  });
  it('staff only for their own restaurant, a rider only when assigned', async () => {
    order.branch = { restaurantId: 'theirs' };
    order.assignment = { rider: { userId: 'rider1' } };
    for (const user of [{ id: 'a', role: 'ADMIN' }, { id: 'k', role: 'KITCHEN' }, { id: 'rider2', role: 'RIDER' }]) {
      session = { user };
      expect((await get()).status).toBe(403);
    }
    session = { user: { id: 'rider1', role: 'RIDER' } };
    expect((await get()).status).toBe(200);
    order.branch = { restaurantId: 'mine' };
    session = { user: { id: 'a', role: 'ADMIN' } };
    expect((await get()).status).toBe(200);
  });
  it('is never earlier than the food while it is cooking, even with a rider waiting', async () => {
    order = { ...order, status: 'PREPARING', estimatedReadyAt: new Date(Date.now() + 30 * 60_000), address: { latitude: 1, longitude: 1 },
      assignment: { rider: { userId: 'r', currentLat: 1, currentLng: 1 } } };
    const body = await (await get()).json();
    expect(body.source).toBe('KITCHEN_READY');
    expect(new Date(body.etaAt).getTime()).toBeGreaterThan(order.estimatedReadyAt.getTime());
  });
  it('200 for the owning customer', async () => {
    expect((await get()).status).toBe(200);
  });
});

describe('arrival time', () => {
  const door = { latitude: 16.32, longitude: 80.45 };
  const kitchen = { restaurantId: 'mine', latitude: 16.3, longitude: 80.44 };
  const rider = { userId: 'rider1', currentLat: 16.31, currentLng: 80.43 };
  const job = (id: string, status: string) => ({ id, status, order: { code: id, address: { line1: 'x', city: 'y', ...door }, branch: { name: 'b', ...kitchen, restaurant: { name: 'r' } } } });
  /** Ten minutes and 3 km between any two places. */
  const even = async (from: unknown[], to: unknown[]) => ({ min: from.map(() => to.map(() => 10)), km: from.map(() => to.map(() => 3)) });

  beforeEach(() => {
    prep = null;
    jobs = [job('a1', 'PICKED_UP')];
    road.matrix.mockReset().mockImplementation(even);
    road.routes.mockReset().mockResolvedValue([{ distanceKm: 3, durationMin: 10, polyline: 'line', steps: [], legs: [] }]);
    order = { ...order, address: door, branch: kitchen, assignment: { id: 'a1', riderId: 'rp', status: 'PICKED_UP', assignedAt: new Date(), rider } };
  });

  it('follows the roads from the rider to the door, once for everybody watching', async () => {
    const [a, b] = await Promise.all([get('shared'), get('shared')]);
    const body = await a.json();
    expect(body).toMatchObject({ orderId: 'shared', status: 'OUT_FOR_DELIVERY', etaMin: 12, remainingKm: 3, polyline: 'line', source: 'RIDER_GPS', routeSource: 'road' });
    expect(Date.parse(body.updatedAt)).toBeGreaterThan(0);
    expect(await b.json()).toEqual(body);
    await get('shared');
    expect(road.matrix).toHaveBeenCalledTimes(1);
    expect(road.routes.mock.calls[0]![0]).toEqual([{ lat: 16.31, lng: 80.43 }, { lat: 16.32, lng: 80.45 }]);
    session = { user: { id: 'other', role: 'CUSTOMER' } };
    expect((await get('shared')).status).toBe(403);
  });

  it('before pickup it waits for the food and does not show where the rider is', async () => {
    order.status = 'PREPARING';
    order.assignment.status = 'ACCEPTED';
    jobs = [job('a1', 'ACCEPTED')];
    prep = { acceptedAt: new Date(), predictedPrepMin: 30 };
    // Food in 30, hand-over 2, ride 10, hand-over 2.
    expect(await (await get()).json()).toMatchObject({ etaMin: 44, source: 'RIDER_GPS' });
    expect(road.routes.mock.calls[0]![0][0]).toEqual({ lat: 16.3, lng: 80.44 });
  });

  it('draws no line past another customer', async () => {
    jobs = [job('other', 'PICKED_UP'), job('a1', 'PICKED_UP')];
    const body = await (await get()).json();
    expect(body.etaMin).toBe(24);
    expect(body).not.toHaveProperty('polyline');
  });

  it('is an estimate without a line when the engine does not answer', async () => {
    road.matrix.mockRejectedValue(new Error('slow'));
    const body = await (await get()).json();
    expect(body).toMatchObject({ routeSource: 'estimate', source: 'RIDER_GPS' });
    expect(body).not.toHaveProperty('polyline');
  });
});
