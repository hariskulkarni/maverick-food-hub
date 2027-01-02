/**
 * The ONE definition of "an order that counts as revenue", shared by the
 * dashboard, reports and exports (P1-6).
 *
 * An INCLUDE-list (not an exclude-list) so a new status never silently counts
 * as money. Counts orders the restaurant has (or is) fulfilling with payment
 * secured (or COD in hand): RECEIVED through DELIVERED, incl. in-flight
 * delivery exceptions that may still be handed over.
 *
 * Excluded: PAYMENT_PENDING / PAYMENT_FAILED (no money), every CANCELLED_*,
 * DELIVERY_FAILED (terminal, refund path) and the REFUND_* funnel.
 */
import { OrderStatus } from '@prisma/client';
import { clampTwo } from '@/lib/utils';

export const REVENUE_STATUSES: OrderStatus[] = [
  OrderStatus.RECEIVED,
  OrderStatus.ACCEPTED,
  OrderStatus.PREPARING,
  OrderStatus.READY,
  OrderStatus.RIDER_ASSIGNED,
  OrderStatus.RIDER_REACHED_RESTAURANT,
  OrderStatus.PICKED_UP,
  OrderStatus.OUT_FOR_DELIVERY,
  OrderStatus.RIDER_REACHED_CUSTOMER,
  OrderStatus.DELIVERY_OTP_FAILED,
  OrderStatus.CUSTOMER_UNREACHABLE,
  OrderStatus.DELIVERED,
];

/** Prisma `status` filter for revenue-counting orders. */
export const REVENUE_STATUS_FILTER = { in: REVENUE_STATUSES };

/** Spread into an order `where`: orders that count as sales. One placed in payment test mode never does. */
export const REVENUE_ORDER = { isTest: false, status: REVENUE_STATUS_FILTER };

/** The parts of an order's value, for a Prisma `select` or `_sum`. */
export const ORDER_VALUE = { subtotal: true, discountAmount: true, taxAmount: true, deliveryFee: true, packagingFee: true } as const;

/**
 * What an order (or a `_sum` of orders) sold for. `Order.total` is less: wallet money, points, the signup bonus and a
 * table deposit are already taken off it, but they pay for the food like cash does.
 */
export const orderValue = (o: { [K in keyof typeof ORDER_VALUE]: unknown }) =>
  clampTwo(Number(o.subtotal ?? 0) - Number(o.discountAmount ?? 0) + Number(o.taxAmount ?? 0) + Number(o.deliveryFee ?? 0) + Number(o.packagingFee ?? 0));

/** Statuses that mean the order was cancelled at some point (incl. refunds that followed a cancellation are matched via cancelledAt). */
export const CANCELLED_STATUSES: OrderStatus[] = [
  OrderStatus.CANCELLED,
  OrderStatus.CANCELLED_BY_CUSTOMER,
  OrderStatus.CANCELLED_BY_RESTAURANT,
  OrderStatus.CANCELLED_BY_ADMIN,
];
