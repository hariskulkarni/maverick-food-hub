/**
 * Real-PostgreSQL proof for the map reads: the rider's next stop and stop order, the customer's ETA,
 * the orders waiting for a rider, who a restaurant admin may look up, and road-time ranking off.
 * Handlers and queries run for real; only the session is stubbed. No route server: times are estimates.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let session: any = null;
vi.mock('@/server/rider-auth', () => ({ auth: async () => session }));
vi.mock('@/server/auth', () => ({ auth: async () => session }));

import { prisma } from '@/server/db';
import { POST as nextStop } from '@/app/api/rider/route/route';
import { POST as stops } from '@/app/api/rider/stops/route';
import { GET as eta } from '@/app/api/delivery/eta/[orderId]/route';
import { loadWaitingOrders } from '@/server/waiting-orders';
import { riderViewer } from '@/server/rider-view';
import { suggestRiders } from '@/server/rider-allocator';
import { makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

const HERE = { lat: 18.51, lng: 73.86 };
const as = (role: string, id: string) => { session = { user: { id, role } }; };
const post = (handler: typeof nextStop, body: unknown) =>
  handler(new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) }));
const getEta = (orderId: string) => eta(new Request('http://x/api') as any, { params: Promise.resolve({ orderId }) });

beforeEach(() => {
  session = null;
  vi.stubEnv('VALHALLA_URL', '');
});

async function onTheRoad() {
  const shop = await makeRestaurant();
  const rider = await makeRider();
  await prisma.riderProfile.update({ where: { id: rider.profile.id }, data: { currentLat: HERE.lat, currentLng: HERE.lng } });
  const [first, second, asked] = [await makeOrder(shop.branch.id), await makeOrder(shop.branch.id), await makeOrder(shop.branch.id)];
  const job = (orderId: string, status: 'ACCEPTED' | 'PICKED_UP' | 'PENDING') => makeAssignment({ orderId, riderId: rider.profile.id, status });
  return {
    shop, rider, first, second, asked,
    a1: await job(first.order.id, 'ACCEPTED'), a2: await job(second.order.id, 'PICKED_UP'), a3: await job(asked.order.id, 'PENDING')
  };
}

describe('map reads on a real database', () => {
  it('gives the rider the next stop of their own order only', async () => {
    const t = await onTheRoad();
    as('RIDER', t.rider.user.id);
    const to = async (assignmentId: string) => (await (await post(nextStop, { assignmentId, ...HERE })).json()).destination;
    expect(await to(t.a1.id)).toMatchObject({ lat: 18.52, lng: 73.85 });
    expect(await to(t.a2.id)).toMatchObject({ lat: 18.53, lng: 73.84 });
    as('RIDER', (await makeRider()).user.id);
    expect((await post(nextStop, { assignmentId: t.a1.id, ...HERE })).status).toBe(404);
  });

  it('orders the accepted stops and leaves out the unanswered one', async () => {
    const t = await onTheRoad();
    as('RIDER', t.rider.user.id);
    const plan = await (await post(stops, HERE)).json();
    const seen = plan.stops.map((s: any) => `${s.assignmentId}:${s.type}`);
    expect([...seen].sort()).toEqual([`${t.a1.id}:pickup`, `${t.a1.id}:drop`, `${t.a2.id}:drop`].sort());
    expect(seen.indexOf(`${t.a1.id}:pickup`)).toBeLessThan(seen.indexOf(`${t.a1.id}:drop`));
  });

  it('works out an ETA for the customer and refuses a stranger', async () => {
    const t = await onTheRoad();
    as('CUSTOMER', t.first.customer.id);
    const body = await (await getEta(t.first.order.id)).json();
    expect(body).toMatchObject({ orderId: t.first.order.id, source: 'RIDER_GPS', routeSource: 'estimate' });
    expect(body.etaMin).toBeGreaterThan(0);
    expect(body.polyline).toBeUndefined();
    as('CUSTOMER', t.second.customer.id);
    expect((await getEta(t.first.order.id)).status).toBe(403);
  });

  it('lists only orders without a rider, for the branches asked', async () => {
    const t = await onTheRoad();
    const waiting = await makeOrder(t.shop.branch.id);
    const refused = await makeOrder(t.shop.branch.id);
    await makeAssignment({ orderId: refused.order.id, riderId: t.rider.profile.id, status: 'REJECTED' }, false);
    await makeOrder((await makeRestaurant()).branch.id);
    const ids = (await loadWaitingOrders([t.shop.branch.id])).map((o) => o.id);
    expect(ids.sort()).toEqual([waiting.order.id, refused.order.id].sort());
  });

  it('shows a rider to the admin whose food they carry, and to no other restaurant', async () => {
    const t = await onTheRoad();
    as('ADMIN', t.shop.owner.id);
    expect(((await riderViewer(t.rider.profile.id)) as Response).status).toBe(403); // not approved yet
    const other = await makeRestaurant();
    await prisma.restaurant.updateMany({ where: { id: { in: [t.shop.restaurant.id, other.restaurant.id] } }, data: { status: 'ACTIVE' } });
    expect(await riderViewer(t.rider.profile.id)).toMatchObject({ own: { id: t.a2.id, status: 'PICKED_UP' } });
    as('ADMIN', other.owner.id);
    expect(((await riderViewer(t.rider.profile.id)) as Response).status).toBe(404);
  });

  it('still ranks the nearer rider first without a route server', async () => {
    const { shop, rider } = await onTheRoad();
    const far = await makeRider();
    await prisma.riderProfile.update({ where: { id: far.profile.id }, data: { currentLat: 19.5, currentLng: 73.85 } });
    const { order } = await makeOrder(shop.branch.id);
    const ids = (await suggestRiders(order.id)).map((r) => r.riderId);
    expect(ids.indexOf(rider.profile.id)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(rider.profile.id)).toBeLessThan(ids.indexOf(far.profile.id));
  });
});
