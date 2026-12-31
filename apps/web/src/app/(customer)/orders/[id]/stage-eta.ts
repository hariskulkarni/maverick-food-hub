import { STATUS_PROGRESSION } from '@/lib/utils';

const stageMinutes = (idx: number) => Math.max(5, (STATUS_PROGRESSION.length - idx - 1) * 7 + 3);

/**
 * Rough minutes left until delivery, counted from the order's last step. Null when there is nothing honest to show:
 * not a delivery, not accepted yet, scheduled for later, finished, or the estimate has already passed.
 */
export function stageEtaMinutes(
  order: {
    status: string;
    fulfillmentType?: string | null;
    scheduledFor?: string | null;
    estimatedReadyAt?: string | null;
    statusEvents?: { status: string; createdAt: string }[];
  },
  now: number,
): number | null {
  const steps = STATUS_PROGRESSION as readonly string[];
  const idx = steps.indexOf(order.status);
  if (idx < 1 || order.status === 'DELIVERED' || order.scheduledFor) return null;
  if (order.fulfillmentType && order.fulfillmentType !== 'DELIVERY') return null;
  const ready = steps.indexOf('READY');
  if (idx < ready && order.estimatedReadyAt) {
    // Never earlier than the food itself: the time until it is ready, then the usual time from there.
    const toReady = Math.ceil((new Date(order.estimatedReadyAt).getTime() - now) / 60_000);
    return toReady > 0 ? toReady + stageMinutes(ready) : null;
  }
  const since = order.statusEvents?.filter((e) => e.status === order.status).at(-1)?.createdAt;
  if (!since) return null;
  const estimate = stageMinutes(idx);
  const left = Math.ceil(estimate - (now - new Date(since).getTime()) / 60_000);
  return left > 0 ? Math.min(left, estimate) : null;
}
