/**
 * Who counts as a rider. Every rider count, dispatch query and "rating so far" reads these,
 * so a suspended rider cannot be counted on one page and left out on another.
 */
import { AssignmentStatus, OrderStatus, type Prisma } from '@prisma/client';

/** An account that may work: not suspended, not deleted. */
export const ACTIVE_USER = { deletedAt: null, suspendedAt: null } satisfies Prisma.UserWhereInput;

/**
 * Suspended, but only as a pause of rider work: the rider may sign in to see pay and the reason. The two times must
 * be equal, so a suspension written by any other path locks the account.
 */
export const isPausedRider = (u: { suspendedAt: Date | null; riderProfile?: { pausedAt: Date | null } | null }): boolean =>
  !!u.suspendedAt && u.riderProfile?.pausedAt?.getTime() === u.suspendedAt.getTime();

/** The fleet, for counts: approved riders with an active account. Pre-launch test riders are never counted. */
export const ACTIVE_RIDER = {
  approvedAt: { not: null },
  user: { ...ACTIVE_USER, isTestAccount: false },
} satisfies Prisma.RiderProfileWhereInput;

export const ONLINE_RIDER = { ...ACTIVE_RIDER, isOnline: true } satisfies Prisma.RiderProfileWhereInput;

/** Same rule as ACTIVE_RIDER, for a row that is already loaded. */
export function isActiveRider(r: { approvedAt: Date | null; user: { deletedAt: Date | null; suspendedAt: Date | null; isTestAccount: boolean } }): boolean {
  return !!r.approvedAt && !r.user.deletedAt && !r.user.suspendedAt && !r.user.isTestAccount;
}

/** Select next to `rating`: how many customer ratings are behind it (the same rows reviews/rider-rating.ts averages). */
export const RATING_COUNT = {
  select: {
    assignments: { where: { status: AssignmentStatus.DELIVERED, order: { feedback: { is: { deliveryRating: { not: null }, moderationStatus: 'PUBLISHED' } } } } },
  },
} satisfies Prisma.RiderProfileCountOutputTypeDefaultArgs;

/** The rating, or null before the first one: a new profile starts at 5.0 without any. */
export const earnedRating = (r: { rating: number; _count: { assignments: number } }): number | null =>
  r._count.assignments > 0 ? r.rating : null;

export const OPEN_ASSIGNMENT: AssignmentStatus[] = [AssignmentStatus.PENDING, AssignmentStatus.ACCEPTED, AssignmentStatus.PICKED_UP];

/** Past the point where an order can simply go back to the pool. */
export const ON_THE_WAY: OrderStatus[] = [
  OrderStatus.RIDER_ASSIGNED, OrderStatus.RIDER_REACHED_RESTAURANT, OrderStatus.PICKED_UP, OrderStatus.OUT_FOR_DELIVERY,
  OrderStatus.RIDER_REACHED_CUSTOMER, OrderStatus.DELIVERY_OTP_FAILED, OrderStatus.CUSTOMER_UNREACHABLE,
];

/** An order on the way with a rider who was suspended: staff have to act on it. */
export const HELD_BY_SUSPENDED = {
  status: { in: ON_THE_WAY },
  assignment: { is: { status: { in: OPEN_ASSIGNMENT }, rider: { user: { suspendedAt: { not: null } } } } },
} satisfies Prisma.OrderWhereInput;

/** Marks the live-ops alert for such an order (type RIDER_NOT_MOVING). */
export const SUSPENDED_ALERT = 'rider was suspended';
