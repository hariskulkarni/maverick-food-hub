/**
 * Orders the restaurant never accepted: cancel them, refund the customer and tell them.
 *
 * The guarded transition (from RECEIVED) lets exactly one of "accept" and "cancel" win, so an accepted
 * order is never cancelled and a repeated run does nothing. Unpaid online orders are not RECEIVED yet
 * (server/jobs/unpaid-online-orders-sweep.ts closes those).
 */
import { OrderStatus } from '@prisma/client';
import { prisma } from './db';
import { refundAfterRestaurantCancel } from './cancel-refund';
import { acceptClockStart, envMin, resolveOrderEscalations } from './escalations';
import { log } from './log';
import { transitionOrder, OrderTransitionError } from './orders';

export const UNACCEPTED_NOTE = 'The restaurant did not accept this order in time.';
/** Older orders are left to people: after a long outage, or on the first run, this must not refund a backlog. */
const TOO_OLD_MS = 24 * 3_600_000;
const BUDGET_MS = 40_000; // the cron's curl gives up at 55 s; the next run continues

export async function cancelUnacceptedOrders(now = new Date()): Promise<{ cancelled: number; refundsStarted: number; needReview: number; failed: number }> {
  const waitMs = envMin('UNACCEPTED_CANCEL_MIN', 15) * 60_000;
  const out = { cancelled: 0, refundsStarted: 0, needReview: 0, failed: 0 };
  const deadline = Date.now() + BUDGET_MS;
  const waiting = await prisma.order.findMany({
    where: { status: OrderStatus.RECEIVED, placedAt: { lte: new Date(+now - waitMs) } },
    select: {
      id: true,
      placedAt: true,
      scheduledFor: true,
      branch: { select: { hours: true } },
      statusEvents: { where: { status: OrderStatus.RECEIVED }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
    },
    orderBy: { placedAt: 'asc' },
  });
  for (const o of waiting) {
    if (Date.now() > deadline) break;
    const waited = +now - +acceptClockStart(o, o.statusEvents[0]?.createdAt);
    if (waited < waitMs || waited > TOO_OLD_MS) continue;
    try {
      await transitionOrder(o.id, OrderStatus.CANCELLED_BY_RESTAURANT, { from: OrderStatus.RECEIVED, note: UNACCEPTED_NOTE });
    } catch (e) {
      if (e instanceof OrderTransitionError) continue; // accepted or cancelled at this very moment
      out.failed++;
      log.error({ orderId: o.id, err: (e as Error).message }, 'unaccepted order not cancelled');
      continue;
    }
    out.cancelled++;
    try {
      const refund = await refundAfterRestaurantCancel(o.id);
      if (refund === 'STARTED') out.refundsStarted++;
      if (refund === 'REVIEW') out.needReview++;
      await resolveOrderEscalations(o.id);
    } catch (e) {
      out.failed++;
      log.error({ orderId: o.id, err: (e as Error).message }, 'unaccepted order cancelled, but its refund was not started');
    }
  }
  if (out.cancelled || out.failed) log.warn(out, 'unaccepted orders sweep');
  return out;
}
