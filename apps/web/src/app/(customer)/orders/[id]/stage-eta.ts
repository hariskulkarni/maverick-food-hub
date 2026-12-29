import { STATUS_PROGRESSION } from '@/lib/utils';

/**
 * Rough minutes left, counted from the order's last step. Null when there is nothing honest to show:
 * not accepted yet, scheduled for later, finished, or the estimate has already passed.
 */
export function stageEtaMinutes(
  order: { status: string; scheduledFor?: string | null; statusEvents?: { status: string; createdAt: string }[] },
  now: number,
): number | null {
  const idx = (STATUS_PROGRESSION as readonly string[]).indexOf(order.status);
  if (idx < 1 || order.status === 'DELIVERED' || order.scheduledFor) return null;
  const since = order.statusEvents?.filter((e) => e.status === order.status).at(-1)?.createdAt;
  if (!since) return null;
  const estimate = Math.max(5, (STATUS_PROGRESSION.length - idx - 1) * 7 + 3);
  const left = Math.ceil(estimate - (now - new Date(since).getTime()) / 60_000);
  return left > 0 ? Math.min(left, estimate) : null;
}
