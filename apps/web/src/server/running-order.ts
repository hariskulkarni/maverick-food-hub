import type { OrderStatus } from '@prisma/client';
import { prisma } from '@/server/db';
import { stepStatus } from '@/lib/utils';
import type { RunningOrder } from '@/lib/running-order';

const RUNNING: OrderStatus[] = [
  'PAYMENT_PENDING', 'PAYMENT_FAILED', 'RECEIVED', 'ACCEPTED', 'PREPARING', 'READY', 'RIDER_ASSIGNED', 'RIDER_REACHED_RESTAURANT',
  'PICKED_UP', 'OUT_FOR_DELIVERY', 'RIDER_REACHED_CUSTOMER', 'DELIVERY_OTP_FAILED', 'CUSTOMER_UNREACHABLE',
];
/** An order nobody closed is not running any more after this long. */
const STALE_MS = 12 * 3_600_000;

/** The newest order of this customer that is still on its way to them, and whether there are others. */
export async function runningOrder(customerId: string, now = Date.now()): Promise<RunningOrder | null> {
  const since = new Date(now - STALE_MS);
  const orders = await prisma.order.findMany({
    where: {
      customerId,
      status: { in: RUNNING },
      OR: [{ placedAt: { gt: since } }, { scheduledFor: { gt: since, lt: new Date(now + STALE_MS) } }],
    },
    orderBy: { placedAt: 'desc' },
    take: 2,
    select: {
      id: true, status: true, fulfillmentType: true, deliveryOtp: true, deliveryOtpVerified: true,
      branch: { select: { restaurant: { select: { name: true } } } },
    },
  });
  const o = orders[0];
  if (!o) return null;
  return {
    id: o.id,
    status: o.status,
    fulfillmentType: o.fulfillmentType,
    restaurantName: o.branch.restaurant.name,
    // Only that a code is wanted: the code itself stays on the order page.
    needsCode: stepStatus(o.status) === 'OUT_FOR_DELIVERY' && !!o.deliveryOtp && !o.deliveryOtpVerified,
    more: orders.length > 1,
  };
}
