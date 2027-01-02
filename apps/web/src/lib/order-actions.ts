/**
 * Pure helpers for the restaurant order boards (admin + kitchen).
 */

/**
 * The hand-over action for a READY order that has no rider leg. PICKUP and
 * DINE_IN orders finish READY → DELIVERED (ALLOWED_NEXT in server/orders.ts);
 * DELIVERY orders are completed by the rider's OTP hand-over instead, so they
 * get a button only while no rider has taken them (delivered by the restaurant's own staff).
 */
export function completionAction(o: { status: string; fulfillmentType?: string | null; assignment?: { status?: string } | null }): { next: 'DELIVERED'; label: string } | null {
  if (o.status !== 'READY') return null;
  if (o.fulfillmentType === 'PICKUP') return { next: 'DELIVERED', label: 'Mark collected' };
  if (o.fulfillmentType === 'DINE_IN') return { next: 'DELIVERED', label: 'Mark served — complete' };
  if (needsRider(o) && !hasRider(o)) return { next: 'DELIVERED', label: 'Delivered by our staff' };
  return null;
}

/** Asked before a restaurant closes a delivery order itself: it cannot be undone. */
export const OWN_DELIVERY_CONFIRM = 'Has your own staff handed this order to the customer? It will be marked delivered and taken off the riders’ list.';

/** True while a rider holds the order (offered, accepted or picked up). */
export function hasRider(o: { assignment?: { status?: string } | null }): boolean {
  return ['PENDING', 'ACCEPTED', 'PICKED_UP'].includes(o.assignment?.status ?? '');
}

/** True when the order needs a rider (DELIVERY, or unspecified legacy rows). */
export function needsRider(o: { fulfillmentType?: string | null }): boolean {
  return !o.fulfillmentType || o.fulfillmentType === 'DELIVERY';
}

/**
 * Every cancelled order status. Reject still writes legacy CANCELLED while
 * customer/restaurant/admin cancels write CANCELLED_BY_*; filters must match
 * all of them.
 */
export const CANCELLED_STATUSES = ['CANCELLED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN'] as const;

export function isCancelledStatus(status: string): boolean {
  return (CANCELLED_STATUSES as readonly string[]).includes(status);
}

/** How the kitchen app knows an order that no person accepted: nobody has heard of it yet. */
export const AUTO_ACCEPT_NOTE = 'Auto-accepted (restaurant setting)';
