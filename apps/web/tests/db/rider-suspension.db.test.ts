/** A suspended rider is offline, uncounted and off dispatch; their orders go back to the pool or raise an alert. */
import { beforeAll, expect, it, vi } from 'vitest';

const push = vi.hoisted(() => ({ notifyRidersOfNewOrder: vi.fn(async () => {}) }));
vi.mock('@/server/rider-push', async (orig) => ({ ...(await orig<object>()), ...push }));

import { ACTIVE_RIDER, ONLINE_RIDER, RATING_COUNT, earnedRating, isActiveRider } from '@/server/active-rider';
import { prisma } from '@/server/db';
import { SETTLED_ALERT, runEscalationScan } from '@/server/escalations';
import { loadFleetSnapshot } from '@/server/live-fleet';
import { computeFleetStats } from '@/lib/live-fleet';
import { businessHealth } from '@/server/observability/q-business';
import { platformKpis } from '@/server/platform-analytics';
import { adminSetSuspended } from '@/server/platform-user-admin';
import { checkRiderEligibility } from '@/server/rider-eligibility';
import { parkSuspendedRiders } from '@/server/rider-suspension';
import { makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

let branchId: string;
let actor: { id: string; role: 'SUPER_ADMIN' };
beforeAll(async () => {
  branchId = (await makeRestaurant()).branch.id;
  const su = await prisma.user.create({ data: { role: 'SUPER_ADMIN', name: 'Super' } });
  actor = { id: su.id, role: 'SUPER_ADMIN' };
});

/** [active, online] as the dashboard, live ops, analytics and observability each show them. */
const counts = async () => {
  const [kpis, { riders: obs }] = await Promise.all([platformKpis(), businessHealth(new Date(Date.now() - 3600_000), 60)]);
  const h = obs.heartbeat;
  return [
    await prisma.riderProfile.count({ where: ACTIVE_RIDER }), await prisma.riderProfile.count({ where: ONLINE_RIDER }),
    kpis.riders, kpis.online, obs.total, obs.online, h.fresh + h.stale + h.dead + h.none,
  ];
};
const openAlerts = (orderId: string) =>
  prisma.orderEscalation.findMany({ where: { orderId, status: { in: ['OPEN', 'ACKNOWLEDGED'] } } });

it('goes offline, leaves every count, and cannot be given an order', async () => {
  const { user, profile } = await makeRider();
  const before = await counts();
  expect(await adminSetSuspended(actor as never, user.id, true, 'test')).toEqual({ ok: true, heldOrders: 0 });
  const after = await counts();
  expect(after).toEqual(before.map((n) => n - 1));

  const row = await prisma.riderProfile.findUniqueOrThrow({ where: { id: profile.id }, include: { user: true } });
  expect([row.isOnline, isActiveRider(row)]).toEqual([false, false]);
  expect(await prisma.riderStatusEvent.count({ where: { riderId: profile.id, type: 'OFFLINE', source: 'suspended' } })).toBe(1);
  expect(await checkRiderEligibility(profile.id, {} as never)).toMatchObject({ ok: false, code: 'account_inactive' });
});

it('a rider suspended before this rule is not counted even while still flagged online, and the next scan takes them offline', async () => {
  const { user, profile } = await makeRider();
  const before = await counts();
  await prisma.user.update({ where: { id: user.id }, data: { suspendedAt: new Date() } });
  const after = await counts();
  expect(after).toEqual(before.map((n) => n - 1));
  await parkSuspendedRiders();
  expect((await prisma.riderProfile.findUniqueOrThrow({ where: { id: profile.id } })).isOnline).toBe(false);
});

it('an order not picked up yet goes back to the pool', async () => {
  const { user, profile } = await makeRider();
  const { order } = await makeOrder(branchId, { status: 'READY' });
  await makeAssignment({ orderId: order.id, riderId: profile.id, status: 'ACCEPTED' });
  await adminSetSuspended(actor as never, user.id, true, 'test');
  expect(await prisma.riderAssignment.count({ where: { orderId: order.id } })).toBe(0);
  expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('READY');
  expect((await prisma.riderProfile.findUniqueOrThrow({ where: { id: profile.id } })).currentLoad).toBe(0);
  expect(push.notifyRidersOfNewOrder).toHaveBeenCalledWith(order.id);
  expect(await openAlerts(order.id)).toEqual([]);
});

it('an order already on the way stays with the rider and raises one critical alert until it is moved', async () => {
  const { user, profile } = await makeRider();
  await prisma.riderProfile.update({ where: { id: profile.id }, data: { currentLat: 18.52, currentLng: 73.85 } });
  const { order } = await makeOrder(branchId, { status: 'OUT_FOR_DELIVERY' });
  const a = await makeAssignment({ orderId: order.id, riderId: profile.id, status: 'PICKED_UP' });
  await prisma.orderEscalation.create({ data: { orderId: order.id, type: 'RIDER_NOT_MOVING', severity: 'HIGH', status: 'OPEN', message: 'No GPS' } });

  expect(await adminSetSuspended(actor as never, user.id, true, 'test')).toEqual({ ok: true, heldOrders: 1 });
  await parkSuspendedRiders();
  await runEscalationScan();
  const alerts = await openAlerts(order.id);
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toMatchObject({ severity: 'CRITICAL', type: 'RIDER_NOT_MOVING' });
  expect(alerts[0]!.message).toContain('rider was suspended');
  expect(await prisma.riderAssignment.count({ where: { id: a.id } })).toBe(1);

  const { riders } = await loadFleetSnapshot();
  const onMap = riders.find((r) => r.riderId === profile.id);
  expect(onMap).toMatchObject({ suspended: true });
  expect(computeFleetStats([onMap!], Date.now())).toMatchObject({ online: 0, signalLost: 0 });

  const other = await makeRider();
  await prisma.riderAssignment.update({ where: { id: a.id }, data: { riderId: other.profile.id } });
  await runEscalationScan();
  expect((await openAlerts(order.id)).filter((e) => e.message?.includes('suspended'))).toEqual([]);
});

it('"No rider available" is not listed for an order that has a rider, even before the next scan', async () => {
  const { profile } = await makeRider();
  const { order } = await makeOrder(branchId, { status: 'READY' });
  await prisma.orderEscalation.create({ data: { orderId: order.id, type: 'NO_RIDER_AVAILABLE', severity: 'HIGH', status: 'OPEN', message: 'x' } });
  const listed = () => prisma.orderEscalation.count({ where: { orderId: order.id, NOT: { OR: SETTLED_ALERT } } });
  expect(await listed()).toBe(1);
  await makeAssignment({ orderId: order.id, riderId: profile.id, status: 'ACCEPTED' });
  expect(await listed()).toBe(0);
});

it('a rider has no rating until a customer gives one', async () => {
  const { profile } = await makeRider();
  const rating = async () => earnedRating(await prisma.riderProfile.findUniqueOrThrow({ where: { id: profile.id }, select: { rating: true, _count: RATING_COUNT } }));
  const { order, customer } = await makeOrder(branchId, { status: 'DELIVERED' });
  await makeAssignment({ orderId: order.id, riderId: profile.id, status: 'DELIVERED' });
  expect(await rating()).toBeNull();
  await prisma.orderFeedback.create({ data: { orderId: order.id, customerId: customer.id, deliveryRating: 5, windowEndsAt: new Date() } });
  expect(await rating()).toBe(5);
});
