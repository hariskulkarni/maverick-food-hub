import { prisma } from '@/server/db';
import { log } from '@/server/log';
import { clockTime } from '@/lib/prep-time';
import { sendWebPush } from './webpush';

const COPY: Record<string, { title: string; body: (code: string) => string }> = {
  ACCEPTED: { title: 'Order confirmed', body: (c) => `Order ${c} is confirmed by the restaurant.` },
  PREPARING: { title: 'Preparing your order', body: (c) => `Order ${c} is being prepared.` },
  READY: { title: 'Your order is ready', body: (c) => `Order ${c} is ready at the restaurant.` },
  OUT_FOR_DELIVERY: { title: 'Out for delivery', body: (c) => `Order ${c} is on its way.` },
  RIDER_REACHED_CUSTOMER: { title: 'Your rider has arrived', body: (c) => `Order ${c}: your rider is at your door.` },
  CUSTOMER_UNREACHABLE: { title: 'Your rider cannot reach you', body: (c) => `Order ${c}: your rider is at your door. Please go to the door or answer your phone.` },
  DELIVERY_FAILED: { title: 'Order not delivered', body: (c) => `Order ${c} could not be delivered. Open the order for details.` },
  DELIVERED: { title: 'Delivered', body: (c) => `Order ${c} has been delivered. Enjoy!` },
  // These are sent before any refund is attempted, so they must not promise one.
  CANCELLED_BY_RESTAURANT: { title: 'Order cancelled', body: (c) => `Sorry, the restaurant could not take order ${c}, so it is cancelled. Open the order for details.` },
  CANCELLED_BY_ADMIN: { title: 'Order cancelled', body: (c) => `Order ${c} was cancelled by support. Open the order for details.` },
  // An order reaches these only when a refund was really sent.
  REFUND_INITIATED: { title: 'Refund started', body: (c) => `A refund for order ${c} has been started. Open the order for details.` },
  REFUNDED: { title: 'Refunded', body: (c) => `Order ${c} has been refunded. Open the order for details.` }
};

export const MILESTONE_STATUSES = Object.keys(COPY);

/**
 * Web-push a customer-facing order milestone. Opt-in == the user has at least one
 * WebPushSubscription. Best-effort: never throws (sits in the order transition path).
 */
export async function pushOrderMilestone(a: {
  orderId: string;
  code: string;
  customerId: string;
  status: string;
  fulfillmentType: string;
  /** When the kitchen expects the food to be ready. */
  readyAt?: Date | null;
}): Promise<void> {
  const copy = COPY[a.status];
  if (!copy) return;
  // A delivery customer must not come to collect: their next message is "on its way".
  if (a.status === 'READY' && a.fulfillmentType === 'DELIVERY') return;
  try {
    const subs = await prisma.webPushSubscription.count({ where: { userId: a.customerId } });
    if (subs === 0) return;
    await sendWebPush(a.customerId, {
      title: copy.title,
      body: copy.body(a.code) + (a.status === 'ACCEPTED' && a.readyAt ? ` Food ready around ${clockTime(a.readyAt)}.` : ''),
      url: `/orders/${a.orderId}`,
      // Own tag, so a refund notice does not replace the cancellation notice.
      tag: a.status.startsWith('REFUND') ? `refund-${a.orderId}` : `order-${a.orderId}`
    });
  } catch (e) {
    log.error({ err: (e as Error).message, orderId: a.orderId, status: a.status }, 'order milestone web push failed');
  }
}
