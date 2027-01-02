/**
 * Rider pay that is only known when a trip ends. The claim fixes the main amount (server/payouts.ts); these
 * run inside the order transition that closes the trip, using the pay rule in force when it was assigned.
 */
import type { Prisma, RiderAssignment } from '@prisma/client';
import { prisma } from './db';
import { cancelledTripPay, deliveryExtras } from '@/lib/payout-math';
import { istStartOfDay, istStartOfWeek } from '@/lib/ist';
import { distanceFor, getEffectivePayoutRule } from './payouts';

const minutesBetween = (from: Date, to: Date) => (to.getTime() - from.getTime()) / 60_000;

/**
 * Waiting, minutes on the road and milestones for a trip just marked DELIVERED at `deliveredAt`. Saves them on
 * the assignment and returns the amount. Call after updating the rider's profile row in the same transaction:
 * that lock makes two deliveries of one rider count one after the other, so a milestone is paid once.
 */
export async function addDeliveryExtras(tx: Prisma.TransactionClient, a: RiderAssignment, deliveredAt: Date): Promise<number> {
  const trips = (since: Date) =>
    tx.riderAssignment.count({ where: { riderId: a.riderId, status: 'DELIVERED', deliveredAt: { gte: since }, id: { not: a.id }, order: { isTest: false } } });
  const { rule } = await getEffectivePayoutRule(a.riderId, a.assignedAt, tx);
  const order = await tx.order.findUniqueOrThrow({ where: { id: a.orderId }, include: { branch: true, address: true } });
  if (order.isTest) return 0;
  // The arrival is measured from the rider's location, not from the "I'm here" button.
  const arrival = await tx.riderArrival.findUnique({ where: { orderId_phase: { orderId: a.orderId, phase: 'pickup' } } });
  // An order can change hands: this rider waits from their own assignment on.
  const waitFrom = arrival && (arrival.at > a.assignedAt ? arrival.at : a.assignedAt);
  const extra = deliveryExtras(
    rule,
    {
      distanceKm: distanceFor(order),
      placedAt: a.assignedAt,
      subtotal: Number(order.subtotal),
      paymentMethod: order.paymentMethod,
      waitMinutes: a.pickedUpAt && waitFrom ? minutesBetween(waitFrom, a.pickedUpAt) : 0,
      activeMinutes: a.pickedUpAt ? minutesBetween(a.pickedUpAt, deliveredAt) : 0,
      riderTripsTodayBeforeThis: await trips(istStartOfDay(deliveredAt)),
      riderTripsThisWeekBeforeThis: await trips(istStartOfWeek(deliveredAt)),
    },
    Number(a.earningsAmt) - Number(a.tipAmt),
  );
  if (extra > 0) {
    await tx.riderAssignment.update({ where: { id: a.id }, data: { bonusAmt: { increment: extra }, earningsAmt: { increment: extra } } });
  }
  return extra;
}

/** The order was cancelled with the food already on the road: replace the trip's pay with the cancellation share. */
export async function payCancelledTrip(tx: Prisma.TransactionClient, a: RiderAssignment): Promise<void> {
  const { rule } = await getEffectivePayoutRule(a.riderId, a.assignedAt, tx);
  const { isTest } = await tx.order.findUniqueOrThrow({ where: { id: a.orderId }, select: { isTest: true } });
  const pay = isTest ? 0 : cancelledTripPay(rule);
  await tx.riderAssignment.update({
    where: { id: a.id },
    data: { baseEarningsAmt: pay, bonusAmt: 0, tipAmt: 0, earningsAmt: pay, cancelPaidAt: pay > 0 ? new Date() : null },
  });
  if (pay > 0) await tx.riderProfile.update({ where: { id: a.riderId }, data: { totalEarnings: { increment: pay } } });
}

/**
 * A trip that failed after pickup and waits for staff to say whether the rider is paid: the rider marked it failed,
 * or support cancelled it after "customer unreachable". A test order never pays.
 */
export const UNDECIDED_FAILED_TRIP = {
  status: 'CANCELLED',
  pickedUpAt: { not: null },
  cancelPaidAt: null,
  failedTripPay: null,
  earningsAmt: { gt: 0 },
  order: { isTest: false, statusEvents: { some: { status: { in: ['DELIVERY_FAILED', 'CUSTOMER_UNREACHABLE'] } } } },
} satisfies Prisma.RiderAssignmentWhereInput;

/** Pay the full amount fixed when the rider took the trip, or record that it was the rider's fault. Null: already decided. */
export async function decideFailedTrip(assignmentId: string, pay: boolean) {
  return prisma.$transaction(async (tx) => {
    const a = await tx.riderAssignment.findFirst({ where: { id: assignmentId, ...UNDECIDED_FAILED_TRIP }, include: { order: { select: { code: true } } } });
    if (!a) return null;
    // Two people may press at once: only the one who changes the row pays.
    const won = await tx.riderAssignment.updateMany({
      where: { id: a.id, cancelPaidAt: null, failedTripPay: null },
      data: pay ? { failedTripPay: 'PAID', cancelPaidAt: new Date() } : { failedTripPay: 'RIDER_FAULT' },
    });
    if (won.count !== 1) return null;
    const amount = Number(a.earningsAmt.minus(a.tipAmt)); // an old tip was never charged to the customer
    if (pay) await tx.riderProfile.update({ where: { id: a.riderId }, data: { totalEarnings: { increment: amount } } });
    return { riderId: a.riderId, code: a.order.code, amount };
  });
}

/** The order code as the rider's earnings list and statement show it. */
export const tripLabel = (a: { cancelPaidAt: Date | null; failedTripPay: string | null; order: { code: string } }) =>
  a.failedTripPay === 'PAID' ? `${a.order.code} (not delivered)` : a.cancelPaidAt ? `${a.order.code} (cancelled)` : a.order.code;
