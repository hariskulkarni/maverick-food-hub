/**
 * Assignment watchdog, run every 2 minutes by the safety-alerts job.
 *
 *  - A rider was assigned but did not accept in time: offer the order to the
 *    next eligible rider who has not had it yet. With nobody left, put it back
 *    in the pool and tell the restaurant.
 *  - Food is ready and no rider has it: tell the restaurant, and repeat while
 *    it stays true. (`alertIfNoRider` also runs the moment food is ready.)
 *  - An order already picked up is never moved automatically; the restaurant is
 *    told that the replacement rider has not accepted.
 */
import { AssignmentStatus, FulfillmentType, OrderStatus, Prisma } from '@prisma/client';
import { prisma } from '../db';
import { log } from '../log';
import { publish } from '../realtime';
import { autoAssign, RiderAssignError, suggestRiders } from '../rider-allocator';
import { releaseAssignmentBeforePickup } from '../rider-assignment-release';
import { checkRiderEligibility } from '../rider-eligibility';
import { notifyRidersOfNewOrder } from '../rider-push';
import { branchStaffUserIds, pushToStaff } from '../safety/staff-alert';

const MIN = 60_000;

function envMin(key: string, fallback: number): number {
  const v = parseInt(process.env[key] ?? '', 10);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** Minutes a rider has to accept an assigned order. */
export const acceptTimeoutMin = () => envMin('RIDER_ACCEPT_TIMEOUT_MIN', 3);
/** Minutes a ready order may wait without a rider before the restaurant is told. */
export const noRiderAlertMin = () => envMin('NO_RIDER_ALERT_MIN', 3);
/** Minutes before the same order alerts the restaurant again. */
const REPEAT_MIN = 5;
/** Older than this is not a live delivery any more: never offer it to riders or alert about it. */
const MAX_AGE_MIN = 12 * 60;

const BEFORE_PICKUP: OrderStatus[] = [OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY];
const ON_THE_ROAD: OrderStatus[] = [OrderStatus.PICKED_UP, OrderStatus.OUT_FOR_DELIVERY, OrderStatus.RIDER_REACHED_CUSTOMER];

/** One winner per order, per kind, per REPEAT_MIN. */
async function claimAlert(orderId: string, kind: string, now: Date): Promise<boolean> {
  const key = { entityType: 'Order', entityId: orderId, kind };
  const again = await prisma.alertDebounce.updateMany({
    where: { ...key, lastSentAt: { lt: new Date(now.getTime() - REPEAT_MIN * MIN) } },
    data: { lastSentAt: now },
  });
  if (again.count > 0) return true;
  try {
    await prisma.alertDebounce.create({ data: { ...key, lastSentAt: now } });
    return true;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false;
    throw e;
  }
}

async function tellRestaurant(order: { id: string; code: string; branchId: string; status: OrderStatus; branch: { restaurantId: string } }, title: string, body: string, now: Date) {
  // The board listens for `status` on its branch channel and reloads.
  publish(`branch:${order.branchId}:orders`, { kind: 'status', orderId: order.id, status: order.status, at: now.toISOString() });
  const r = await pushToStaff(
    await branchStaffUserIds(order.branchId),
    { title, body, url: '/admin/orders', tag: `rider-${order.id}` },
    'order.no_rider.staff',
    order.branch.restaurantId,
  );
  if (r.sent === 0) log.warn({ orderId: order.id, targets: r.targets }, 'no-rider alert reached nobody at the restaurant');
}

const orderSelect = { id: true, code: true, branchId: true, status: true, branch: { select: { restaurantId: true } } } as const;

/** Food is ready: alert the restaurant now if no rider could take the order. */
export async function alertIfNoRider(orderId: string, now: Date = new Date()): Promise<boolean> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { assignment: { select: { id: true } }, branch: { include: { restaurant: true } }, customer: { select: { isTestAccount: true } } },
  });
  if (!order || order.assignment || order.fulfillmentType !== FulfillmentType.DELIVERY) return false;
  for (const c of await suggestRiders(orderId)) {
    const e = await checkRiderEligibility(c.riderId, order, { requireOnline: true, ignoreFleetFallbackWindow: true, now });
    if (e.ok) return false;
  }
  if (!(await claimAlert(orderId, 'no_rider', now))) return false;
  await tellRestaurant(order, `No rider available: ${order.code}`, 'Food is ready but no rider can take it now. Deliver it yourself, or call the customer.', now);
  return true;
}

async function handleUnaccepted(a: { id: string; riderId: string; order: Prisma.OrderGetPayload<{ select: typeof orderSelect }> }, now: Date) {
  const { order } = a;
  const tried = await prisma.orderEvent.findMany({ where: { orderId: order.id, type: 'ASSIGNED', riderId: { not: null } }, select: { riderId: true } });
  const next = await autoAssign(order.id, {
    excludeRiderIds: [a.riderId, ...tried.map((t) => t.riderId!)],
    source: 'SYSTEM',
    via: 'accept_timeout',
    onlyIfUnaccepted: true,
  });
  if (next) return 'reassigned' as const;

  const released = await prisma.$transaction((tx) => releaseAssignmentBeforePickup(tx, a.id, [AssignmentStatus.PENDING]));
  if (!released) return 'skipped' as const; // accepted at the last second
  publish(`rider:${a.riderId}`, { kind: 'status', orderId: order.id, status: order.status, at: now.toISOString() });
  // Before the food is ready the pool does not list the order; READY offers it as usual.
  if (order.status === OrderStatus.READY) {
    publish('rider:pool', { kind: 'order:new', orderId: order.id, branchId: order.branchId });
    await notifyRidersOfNewOrder(order.id);
  }
  if (await claimAlert(order.id, 'no_rider', now)) {
    await tellRestaurant(order, `Rider did not accept: ${order.code}`, 'No other rider could take it yet. Assign one, or deliver it yourself.', now);
  }
  return 'released' as const;
}

export async function runAssignmentWatchdog(now: Date = new Date()) {
  const result = { reassigned: 0, released: 0, skipped: 0, alerted: 0 };

  const oldest = new Date(now.getTime() - MAX_AGE_MIN * MIN);
  const unaccepted = (statuses: OrderStatus[], sort: Prisma.SortOrder) =>
    prisma.riderAssignment.findMany({
      where: {
        status: AssignmentStatus.PENDING,
        assignedAt: { lt: new Date(now.getTime() - acceptTimeoutMin() * MIN), gt: oldest },
        order: { status: { in: statuses } },
      },
      select: { id: true, riderId: true, order: { select: orderSelect } },
      orderBy: { assignedAt: sort },
      take: 50,
    });
  // On-the-road rows are only alerted, so they stay in their result until the
  // delivery ends. Their own query, newest first, keeps them from filling the
  // slots of orders that still need a rider.
  const rows = [...(await unaccepted(BEFORE_PICKUP, 'asc')), ...(await unaccepted(ON_THE_ROAD, 'desc'))];
  for (const a of rows) {
    try {
      if (ON_THE_ROAD.includes(a.order.status)) {
        if (await claimAlert(a.order.id, 'handover_unaccepted', now)) {
          await tellRestaurant(a.order, `New rider has not accepted: ${a.order.code}`, 'The order is already out. Call the rider or choose another one.', now);
          result.alerted++;
        }
        continue;
      }
      result[await handleUnaccepted(a, now)]++;
    } catch (e) {
      if (e instanceof RiderAssignError) result.skipped++;
      else log.error({ err: (e as Error).message, orderId: a.order.id }, 'unaccepted assignment handling failed');
    }
  }

  const waiting = await prisma.order.findMany({
    where: {
      status: OrderStatus.READY,
      fulfillmentType: FulfillmentType.DELIVERY,
      assignment: null,
      readyAt: { lt: new Date(now.getTime() - noRiderAlertMin() * MIN), gt: oldest },
    },
    select: orderSelect,
    orderBy: { readyAt: 'asc' },
    take: 50,
  });
  for (const o of waiting) {
    try {
      if (!(await claimAlert(o.id, 'no_rider', now))) continue;
      await tellRestaurant(o, `Still no rider: ${o.code}`, 'Food is ready and no rider has taken it. Assign one, deliver it yourself, or call the customer.', now);
      result.alerted++;
    } catch (e) {
      log.error({ err: (e as Error).message, orderId: o.id }, 'no-rider alert failed');
    }
  }
  return result;
}
