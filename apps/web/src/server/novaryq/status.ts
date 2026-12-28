/**
 * CONTRACT §3: apply a Novaryq POS order status to the Flavrly order.
 *
 * One table (planStatusAction), every move through transitionOrder (the order
 * state machine). Stale/out-of-order events — occurredAt older than the last
 * applied — are dropped by a conditional update on NovaryqOrderSync.lastStatusAt,
 * which is also the race guard between the inline webhook path and the worker.
 */
import { FulfillmentType, OrderStatus } from '@prisma/client';
import { prisma } from '../db';
import { log } from '../log';
import { refundAfterRestaurantCancel } from '../cancel-refund';
import { transitionOrder } from '../orders';
import { sendNovaryqAlert } from './alerts';
import { novaryqRequest } from './client';
import { loadNovaryqConfig, novaryqFlagOn } from './config';

export type StatusAction =
  | { kind: 'none'; reason: string }
  | { kind: 'transition'; steps: OrderStatus[] }
  | { kind: 'exception'; reason: string };

const KITCHEN_PATH: OrderStatus[] = [OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY];
const TARGET: Record<string, OrderStatus> = {
  SENT: OrderStatus.ACCEPTED,
  IN_PREP: OrderStatus.PREPARING,
  READY: OrderStatus.READY,
};
/** States the order machine lets the restaurant cancel from (ALLOWED_NEXT). */
const RESTAURANT_CANCELLABLE: OrderStatus[] = [OrderStatus.RECEIVED, OrderStatus.ACCEPTED, OrderStatus.PREPARING];
const CANCELLED: OrderStatus[] = [
  OrderStatus.CANCELLED, OrderStatus.CANCELLED_BY_CUSTOMER, OrderStatus.CANCELLED_BY_RESTAURANT,
  OrderStatus.CANCELLED_BY_ADMIN, OrderStatus.REFUND_PENDING, OrderStatus.REFUND_INITIATED, OrderStatus.REFUNDED,
];
const PICKED_UP: OrderStatus[] = [
  OrderStatus.PICKED_UP, OrderStatus.OUT_FOR_DELIVERY, OrderStatus.RIDER_REACHED_CUSTOMER, OrderStatus.DELIVERY_OTP_FAILED,
  OrderStatus.CUSTOMER_UNREACHABLE, OrderStatus.DELIVERY_FAILED, OrderStatus.DELIVERED,
];

/**
 * FL-8 (supersedes the §3 SENT row): SENT accepts the Flavrly order only when the restaurant
 * has auto-accept on; otherwise the first real kitchen action (IN_PREP / READY) accepts it.
 */
export function planStatusAction(
  nqStatus: string,
  current: OrderStatus,
  fulfillment: FulfillmentType,
  opts: { autoAccept: boolean },
): StatusAction {
  if (nqStatus === 'SENT' && !opts.autoAccept) return { kind: 'none', reason: 'auto-accept off: waiting for a kitchen action' };
  const target = TARGET[nqStatus];
  if (target) {
    const from = current === OrderStatus.RECEIVED ? -1 : KITCHEN_PATH.indexOf(current);
    const to = KITCHEN_PATH.indexOf(target);
    if (from === -1 && current !== OrderStatus.RECEIVED) return { kind: 'none', reason: `already ${current}` };
    if (from >= to) return { kind: 'none', reason: `already ${current}` };
    return { kind: 'transition', steps: KITCHEN_PATH.slice(from + 1, to + 1) };
  }
  switch (nqStatus) {
    case 'COMPLETED': {
      // FNI-F2: the POS may close an order without bumping READY (counter service): walk the rest of the
      // kitchen path. The rider completes delivery orders; a pickup / dine-in order is handed over (DELIVERED).
      const from = current === OrderStatus.RECEIVED ? 0 : KITCHEN_PATH.indexOf(current) + 1;
      if (from === 0 && current !== OrderStatus.RECEIVED) return { kind: 'none', reason: `COMPLETED while ${current}` };
      const steps = [...KITCHEN_PATH.slice(from), ...(fulfillment === FulfillmentType.DELIVERY ? [] : [OrderStatus.DELIVERED])];
      return steps.length ? { kind: 'transition', steps } : { kind: 'none', reason: 'rider completes delivery orders' };
    }
    case 'VOIDED':
      if (RESTAURANT_CANCELLABLE.includes(current)) return { kind: 'transition', steps: [OrderStatus.CANCELLED_BY_RESTAURANT] };
      if (CANCELLED.includes(current)) return { kind: 'none', reason: `already ${current}` };
      return {
        kind: 'exception',
        reason: PICKED_UP.includes(current)
          ? `Voided in Novaryq after pickup (Flavrly order is ${current}); not auto-cancelled.`
          : `Voided in Novaryq while the Flavrly order is ${current}; the restaurant can no longer cancel it, ops must decide.`,
      };
    case 'REFUNDED':
      return { kind: 'none', reason: 'refunded in POS (finance follow-up)' };
    default:
      return { kind: 'none', reason: `no Flavrly action for ${nqStatus}` };
  }
}

export interface OrderStatusEvent {
  restaurantId: string;
  /** Flavrly Order.id (we push externalRef = Order.id). */
  externalRef: string;
  /** Novaryq order id, when present. */
  orderId?: string | null;
  status: string;
  occurredAt: string | Date;
}

export type ApplyOutcome =
  | 'applied' | 'noop' | 'exception'
  | 'ignored:unknown_order' | 'ignored:order_mismatch' | 'ignored:stale';

export async function applyOrderStatusEvent(ev: OrderStatusEvent): Promise<ApplyOutcome> {
  const sync = await prisma.novaryqOrderSync.findFirst({
    where: { orderId: ev.externalRef, restaurantId: ev.restaurantId },
    include: {
      order: {
        select: { id: true, code: true, status: true, fulfillmentType: true, branch: { select: { restaurant: { select: { autoAcceptOrders: true } } } } },
      },
    },
  });
  if (!sync) return 'ignored:unknown_order';
  if (sync.novaryqOrderId && ev.orderId && sync.novaryqOrderId !== ev.orderId) {
    log.warn({ orderId: sync.orderId, expected: sync.novaryqOrderId, got: ev.orderId }, 'novaryq.status.order_mismatch');
    return 'ignored:order_mismatch';
  }
  const occurredAt = new Date(ev.occurredAt);
  if (Number.isNaN(occurredAt.getTime())) throw new Error('order status event has no valid occurredAt');

  // Record first (stale guard + race guard); a VOIDED marker also tells the cancel
  // hook in transitionOrder that Novaryq already voided, so no cancel is sent back.
  const guard = await prisma.novaryqOrderSync.updateMany({
    where: { id: sync.id, OR: [{ lastStatusAt: null }, { lastStatusAt: { lte: occurredAt } }] },
    data: { lastStatus: ev.status, lastStatusAt: occurredAt, ...(sync.novaryqOrderId || !ev.orderId ? {} : { novaryqOrderId: ev.orderId }) },
  });
  if (guard.count === 0) {
    log.info({ orderId: sync.orderId, status: ev.status, occurredAt }, 'novaryq.status.stale_ignored');
    return 'ignored:stale';
  }

  const plan = planStatusAction(ev.status, sync.order.status, sync.order.fulfillmentType, {
    autoAccept: sync.order.branch.restaurant.autoAcceptOrders,
  });
  if (plan.kind === 'none') {
    if (ev.status === 'REFUNDED') log.info({ orderId: sync.orderId, code: sync.order.code }, 'novaryq.status.refunded_in_pos');
    return 'noop';
  }
  if (plan.kind === 'exception') {
    const open = await prisma.orderEscalation.findFirst({ where: { orderId: sync.orderId, type: 'POS_VOIDED', status: 'OPEN' } });
    if (!open) {
      await prisma.orderEscalation.create({
        data: { orderId: sync.orderId, type: 'POS_VOIDED', severity: 'HIGH', message: `${sync.order.code}: ${plan.reason}` },
      });
    }
    await sendNovaryqAlert({
      restaurantId: ev.restaurantId,
      kind: 'pos_voided',
      entityId: sync.orderId,
      subject: `Order ${sync.order.code} was voided in Novaryq POS`,
      text: `${plan.reason}\nOpen the order in Flavrly and decide whether to cancel or refund it.`,
    });
    log.warn({ orderId: sync.orderId, reason: plan.reason }, 'novaryq.status.exception');
    return 'exception';
  }
  for (const next of plan.steps) {
    await transitionOrder(sync.orderId, next, { scopeRestaurantId: ev.restaurantId, note: `Novaryq POS: ${ev.status}` });
    if (next === OrderStatus.CANCELLED_BY_RESTAURANT) await refundAfterRestaurantCancel(sync.orderId);
  }
  return 'applied';
}

// ── Missed-webhook fallback (QA-F4) ──────────────────────────────────────────

const POLL_QUIET_MS = 10 * 60_000;
const POLL_LIMIT = 50;
const KITCHEN_FUNNEL: OrderStatus[] = [OrderStatus.RECEIVED, OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY];

/**
 * For pushed orders still in the kitchen funnel whose sync row has been quiet for 10
 * minutes, read the POS status (GET /orders/:id) and apply it through the same §3 path.
 * The poll time is the event time, so a delayed webhook from before the poll is stale.
 */
export async function pollStaleOrderStatuses(restaurantId: string): Promise<{ polled: number; applied: number; errors: number }> {
  const out = { polled: 0, applied: 0, errors: 0 };
  const cfg = await loadNovaryqConfig(restaurantId);
  if (!cfg?.enabled) return out;
  const rows = await prisma.novaryqOrderSync.findMany({
    where: {
      restaurantId,
      state: 'SENT',
      novaryqOrderId: { not: null },
      updatedAt: { lt: new Date(Date.now() - POLL_QUIET_MS) },
      order: { status: { in: KITCHEN_FUNNEL } },
    },
    orderBy: { updatedAt: 'asc' },
    take: POLL_LIMIT,
    select: { orderId: true, novaryqOrderId: true },
  });
  for (const r of rows) {
    out.polled++;
    try {
      const polledAt = new Date();
      const res = await novaryqRequest<{ status?: unknown }>(cfg, 'GET', `/orders/${encodeURIComponent(r.novaryqOrderId!)}`);
      if (typeof res.data?.status !== 'string') continue;
      const outcome = await applyOrderStatusEvent({ restaurantId, externalRef: r.orderId, orderId: r.novaryqOrderId, status: res.data.status, occurredAt: polledAt });
      if (outcome === 'applied' || outcome === 'exception') out.applied++;
    } catch (e) {
      out.errors++;
      log.warn({ orderId: r.orderId, err: (e as Error).message }, 'novaryq.status.poll_failed');
    }
  }
  return out;
}

export async function runNovaryqStatusPoll(): Promise<{ restaurants: number; polled: number; applied: number; errors: number }> {
  const out = { restaurants: 0, polled: 0, applied: 0, errors: 0 };
  if (!novaryqFlagOn()) return out;
  const rows = await prisma.novaryqLocationLink.findMany({ distinct: ['restaurantId'], select: { restaurantId: true } });
  for (const { restaurantId } of rows) {
    const r = await pollStaleOrderStatuses(restaurantId).catch((e) => {
      log.error({ restaurantId, err: (e as Error).message }, 'novaryq.status.poll_restaurant_failed');
      return { polled: 0, applied: 0, errors: 1 };
    });
    out.restaurants++;
    out.polled += r.polled;
    out.applied += r.applied;
    out.errors += r.errors;
  }
  return out;
}
