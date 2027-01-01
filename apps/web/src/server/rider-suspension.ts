/**
 * What happens to a rider's work when the account is suspended. Runs right after a suspension and
 * every minute with the live-ops scan, which also catches riders suspended earlier and an order
 * that was assigned at the same moment.
 *
 *  - the rider goes offline;
 *  - an order not picked up yet goes back to the pool for another rider;
 *  - an order already on the way stays with the rider, who has the food, and raises a critical
 *    alert on /platform/live-ops until staff reassign or close it.
 */
import { AssignmentStatus, OrderStatus } from '@prisma/client';
import { HELD_BY_SUSPENDED, OPEN_ASSIGNMENT, SUSPENDED_ALERT } from './active-rider';
import { audit } from './audit';
import { prisma } from './db';
import { publish } from './realtime';
import { releaseAssignmentBeforePickup } from './rider-assignment-release';
import { recordStatusEvents } from './rider-insights/status-events';
import { notifyRidersOfNewOrder } from './rider-push';

const BEFORE_PICKUP: OrderStatus[] = [OrderStatus.RECEIVED, OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY];

export async function parkSuspendedRiders(userId?: string): Promise<{ released: number; held: number }> {
  const user = { suspendedAt: { not: null }, ...(userId ? { id: userId } : {}) };

  const online = (await prisma.riderProfile.findMany({ where: { isOnline: true, user }, select: { id: true } })).map((r) => r.id);
  if (online.length > 0) {
    await prisma.riderProfile.updateMany({ where: { id: { in: online } }, data: { isOnline: false } });
    await recordStatusEvents(online.map((riderId) => ({ riderId, type: 'OFFLINE', source: 'suspended' })));
  }

  const waiting = await prisma.riderAssignment.findMany({
    where: { status: { in: [AssignmentStatus.PENDING, AssignmentStatus.ACCEPTED] }, rider: { user }, order: { status: { in: BEFORE_PICKUP } } },
    select: { id: true, riderId: true, order: { select: { id: true, status: true, branchId: true } } },
  });
  let released = 0;
  for (const a of waiting) {
    // False when the rider picked it up this second: the alert below, or the next run, has it.
    if (!(await prisma.$transaction((tx) => releaseAssignmentBeforePickup(tx, a.id)))) continue;
    released++;
    const { order } = a;
    await audit('rider.assignment.release', {
      entityType: 'Order', entityId: order.id,
      before: { assignmentId: a.id, riderId: a.riderId },
      after: { released: true, reason: 'rider_suspended' },
    }).catch(() => {});
    if (order.status === OrderStatus.READY) {
      publish('rider:pool', { kind: 'order:new', orderId: order.id, branchId: order.branchId });
      await notifyRidersOfNewOrder(order.id);
    }
    const event = { kind: 'status' as const, orderId: order.id, status: order.status, at: new Date().toISOString() };
    publish(`order:${order.id}`, event);
    publish(`branch:${order.branchId}:orders`, event);
  }

  const held = await prisma.order.findMany({
    where: { ...HELD_BY_SUSPENDED, assignment: { is: { status: { in: OPEN_ASSIGNMENT }, rider: { user } } } },
    select: { id: true, code: true },
  });
  for (const o of held) {
    const active = { orderId: o.id, type: 'RIDER_NOT_MOVING' as const, status: { in: ['OPEN' as const, 'ACKNOWLEDGED' as const] } };
    if (await prisma.orderEscalation.findFirst({ where: { ...active, message: { contains: SUSPENDED_ALERT } }, select: { id: true } })) continue;
    const alert = { severity: 'CRITICAL' as const, status: 'OPEN' as const, message: `${o.code}: rider was suspended while this order is on the way. Choose another rider, or close the order.` };
    // An older "no GPS" alert on the same order becomes this one instead of standing next to it.
    const upgraded = await prisma.orderEscalation.updateMany({ where: active, data: alert });
    if (upgraded.count === 0) await prisma.orderEscalation.create({ data: { orderId: o.id, type: 'RIDER_NOT_MOVING', ...alert } });
  }
  return { released, held: held.length };
}
