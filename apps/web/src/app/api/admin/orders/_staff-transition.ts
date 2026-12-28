/**
 * Rules for the STAFF order-transition route (admin board + kitchen board).
 *
 * transitionOrder() allows every edge the system needs (rider app, payment
 * reconciler, refunds). Staff must only drive the operational ones, so the
 * route allow-lists targets here (P0-3):
 *   - ACCEPTED / PREPARING / READY           — admin or kitchen
 *   - DELIVERED                              — PICKUP / DINE_IN orders, and a READY delivery
 *                                              order no rider has (delivered by own staff)
 *   - CANCELLED_BY_RESTAURANT                — kitchen may reject a new order; later cancels are for
 *                                              the tenant admin (a paid order is refunded)
 * Never: PAYMENT_* → RECEIVED (payment confirmation is the gateway's job), any
 * REFUND_* (only refundOrder / the reconciler), rider-funnel states, legacy
 * CANCELLED.
 */
import { AssignmentStatus, OrderStatus, FulfillmentType, Role } from '@prisma/client';
import { prisma } from '@/server/db';
import { refundAfterRestaurantCancel, type CancelRefund } from '@/server/cancel-refund';

export const STAFF_TARGETS: readonly OrderStatus[] = [
  OrderStatus.ACCEPTED,
  OrderStatus.PREPARING,
  OrderStatus.READY,
  OrderStatus.DELIVERED,
  OrderStatus.CANCELLED_BY_RESTAURANT,
];

const RIDER_HAS_IT: readonly AssignmentStatus[] = [AssignmentStatus.PENDING, AssignmentStatus.ACCEPTED, AssignmentStatus.PICKED_UP];

/** A READY delivery order: the restaurant may finish or cancel it only while no rider has it. */
export function mustHaveNoRider(order: { status: OrderStatus; fulfillmentType: FulfillmentType }, next: OrderStatus): boolean {
  return (
    order.fulfillmentType === FulfillmentType.DELIVERY &&
    order.status === OrderStatus.READY &&
    (next === OrderStatus.DELIVERED || next === OrderStatus.CANCELLED_BY_RESTAURANT)
  );
}

/**
 * Null when allowed, else a user-facing reason + HTTP status (400 illegal
 * target, 403 role). `role` is the caller's membership role (or SUPER_ADMIN).
 */
export function staffTransitionError(
  order: { status: OrderStatus; fulfillmentType: FulfillmentType; assignment?: { status: AssignmentStatus } | null },
  next: OrderStatus,
  role: Role,
): { error: string; status: 400 | 403 } | null {
  if (order.status === next) return null; // idempotent replay
  if (!STAFF_TARGETS.includes(next)) {
    return { error: 'That status can’t be set from the order board.', status: 400 };
  }
  if (next === OrderStatus.DELIVERED && order.fulfillmentType === FulfillmentType.DELIVERY && order.status !== OrderStatus.READY) {
    return { error: 'Delivery orders are completed by the rider.', status: 400 };
  }
  if (
    next === OrderStatus.CANCELLED_BY_RESTAURANT &&
    order.status !== OrderStatus.RECEIVED &&
    role !== Role.ADMIN && role !== Role.SUPER_ADMIN
  ) {
    return { error: 'Only a restaurant admin can cancel an order after it was accepted.', status: 403 };
  }
  if (mustHaveNoRider(order, next) && order.assignment && RIDER_HAS_IT.includes(order.assignment.status)) {
    return { error: 'A rider has this order, so the rider completes it. Contact Flavrly support if the rider is not coming.', status: 400 };
  }
  return null;
}

/**
 * After a restaurant cancellation: record who/why, and send a captured payment
 * back to the customer (cancel-refund.ts).
 */
export async function afterRestaurantCancel(orderId: string, actorId: string | undefined, note: string | undefined): Promise<CancelRefund> {
  await prisma.order.update({
    where: { id: orderId },
    data: { cancelReason: note ?? 'Cancelled by restaurant', cancelledBy: actorId ?? null },
  });
  return refundAfterRestaurantCancel(orderId, actorId);
}
