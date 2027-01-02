import { AssignmentStatus, OrderStatus, type Prisma } from '@prisma/client';
import { payCancelledTrip } from './rider-trip-pay';

/** Order statuses that end the delivery without a hand-over. */
export const DELIVERY_CLOSED_STATUSES: readonly OrderStatus[] = [
  OrderStatus.DELIVERY_FAILED,
  OrderStatus.CANCELLED,
  OrderStatus.CANCELLED_BY_CUSTOMER,
  OrderStatus.CANCELLED_BY_RESTAURANT,
  OrderStatus.CANCELLED_BY_ADMIN,
];

const ACTIVE: readonly AssignmentStatus[] = [AssignmentStatus.PENDING, AssignmentStatus.ACCEPTED, AssignmentStatus.PICKED_UP];

/**
 * When support fails or cancels an order, close the rider's still-active
 * assignment and give back the load slot taken at assignment time, so the
 * rider is free for new orders. A cancellation after pickup still pays the
 * rider the rule's cancellation share. After a failed delivery, or "customer
 * unreachable", staff decide about the full pay (decideFailedTrip).
 * Returns the released rider id, if any.
 */
export async function releaseAssignmentOnOrderClose(
  tx: Prisma.TransactionClient,
  orderId: string,
  next: OrderStatus,
): Promise<string | null> {
  if (!DELIVERY_CLOSED_STATUSES.includes(next)) return null;
  // The order will never be handed over, so there is no cash to collect, even when its rider already gave it up.
  await tx.codCollection.updateMany({
    where: { orderId, status: 'PENDING_COLLECTION' },
    data: { status: 'WAIVED', notes: `Order closed (${next}) before hand-over — no cash collected.` },
  });
  const a = await tx.riderAssignment.findUnique({ where: { orderId } });
  if (!a || !ACTIVE.includes(a.status)) return null;
  const closed = await tx.riderAssignment.updateMany({
    where: { id: a.id, status: a.status },
    data: { status: AssignmentStatus.CANCELLED },
  });
  if (closed.count === 0) return null;
  if (a.status === AssignmentStatus.PICKED_UP && next !== OrderStatus.DELIVERY_FAILED) {
    const unreachable = await tx.orderStatusEvent.count({ where: { orderId, status: OrderStatus.CUSTOMER_UNREACHABLE } });
    if (!unreachable) await payCancelledTrip(tx, a);
  }
  await tx.riderProfile.updateMany({
    where: { id: a.riderId, currentLoad: { gt: 0 } },
    data: { currentLoad: { decrement: 1 } },
  });
  return a.riderId;
}

/**
 * P2-21: the rider can't do a pickup they accepted (vehicle issue, emergency,
 * restaurant problem). Before pickup the ORDER is fine — only the rider leg
 * failed — so we remove the assignment, free the load slot and leave the order
 * READY for the pool. Single-winner on the assignment status. Returns false if
 * the assignment was no longer in one of the `from` statuses.
 */
export async function releaseAssignmentBeforePickup(
  tx: Prisma.TransactionClient,
  assignmentId: string,
  from: readonly AssignmentStatus[] = [AssignmentStatus.ACCEPTED, AssignmentStatus.PENDING],
): Promise<boolean> {
  const a = await tx.riderAssignment.findUnique({ where: { id: assignmentId } });
  if (!a || !from.includes(a.status)) return false;
  // RiderAssignment.orderId is unique and the pool lists only orders with no
  // assignment, so the row is removed (single winner on its status) rather
  // than kept as CANCELLED; the caller writes the audit trail.
  const removed = await tx.riderAssignment.deleteMany({ where: { id: a.id, status: a.status } });
  if (removed.count === 0) return false;
  await tx.riderProfile.updateMany({
    where: { id: a.riderId, currentLoad: { gt: 0 } },
    data: { currentLoad: { decrement: 1 } },
  });
  return true;
}

/**
 * Lock the order row until this transaction ends and return its status as of
 * now. Everything that gives an order to a rider calls this first, so it cannot
 * race a staff delivery or cancellation of the same order.
 */
export async function lockOrderStatus(tx: Prisma.TransactionClient, orderId: string): Promise<OrderStatus> {
  const [row] = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT "status" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
  return row.status;
}
