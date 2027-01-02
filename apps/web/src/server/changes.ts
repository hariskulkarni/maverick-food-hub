/**
 * Tells open staff screens that something changed, so that they load again. An event says only what kind of thing it
 * was: never an id, a name, a phone number or an amount. The screen asks the normal, protected route for the rest.
 *
 *   platform:changes           platform staff (realtime-authz.ts)
 *   group:{rootId}:changes     admins of that restaurant group
 */
import { prisma } from './db';
import { groupRootIdFor } from './group-scope';
import { log } from './log';
import { bus, ORDER_EVENTS, publish, type RealtimeEvent, type Topic } from './realtime';

export interface Where { restaurantId?: string | null; branchId?: string | null; orderId?: string | null }

/** Long enough for one action's several events to become one, and for a transaction around the caller to end. */
const WAIT_MS = 250;
const waiting = new Set<string>();

/** Never throws and never waits: it follows a change that is already saved. Without `where` only the platform hears it. */
export function changed(topic: Topic, where: Where = {}): void {
  const key = [topic, where.orderId, where.branchId, where.restaurantId].join('|');
  if (waiting.has(key)) return;
  waiting.add(key);
  setTimeout(() => {
    waiting.delete(key);
    void announce(topic, where).catch((e) => log.warn({ err: (e as Error).message, topic }, 'change not announced'));
  }, WAIT_MS).unref();
}

async function announce(topic: Topic, where: Where): Promise<void> {
  const event = { kind: 'changed', topic, at: new Date().toISOString() } as const;
  publish('platform:changes', event);
  const restaurantId = where.restaurantId ?? (await restaurantOf(where));
  if (restaurantId) publish(`group:${await groupRootIdFor(restaurantId)}:changes`, event);
}

async function restaurantOf({ orderId, branchId }: Where): Promise<string | undefined> {
  if (orderId) return (await prisma.order.findUnique({ where: { id: orderId }, select: { branch: { select: { restaurantId: true } } } }))?.branch.restaurantId;
  if (branchId) return (await prisma.branch.findUnique({ where: { id: branchId }, select: { restaurantId: true } }))?.restaurantId;
}

/** What an event of the order channels means for the staff screens. */
function onOrderEvent(e: RealtimeEvent): void {
  if (e.kind === 'phone-order.updated') {
    changed('phone', { branchId: e.branchId });
    changed('orders', { branchId: e.branchId });
  } else if ('orderId' in e && e.orderId) {
    changed('orders', { orderId: e.orderId });
    // Who is free and who is on a delivery moves with the order.
    if (e.kind !== 'eta' && e.kind !== 'order:new') changed('riders', { orderId: e.orderId });
  }
}

/** Called once at the start of the server (instrumentation.ts). */
export function watchOrderEvents(): void {
  bus.removeAllListeners(ORDER_EVENTS);
  bus.on(ORDER_EVENTS, onOrderEvent);
}

/** Staff actions that are written to the audit log, by the start of their name. The first match counts. */
const BY_ACTION: [RegExp, Topic[]][] = [
  [/\.(view|export|caller_lookup)$|\.device_history\./, []],
  [/^(kyc|approval|onboarding)\.|^rider\.(application|consent|approve|reject|dedicated|deletion)|^restaurant\.(approve|reject|suspend|reactivate|archive|restore|delete|wizard)/, ['approvals', 'riders']],
  [/^rider\.support\.|^support\.|^bug_report\.update/, ['support']],
  [/^rider\.message\./, ['messages']],
  [/^(rider\.(payout|earnings|failed_trip)|payout|cod|razorpay|pg|youpi|wallet)\b/, ['money']],
  [/^order\.refund/, ['money', 'orders']],
  [/^rider\./, ['riders']],
  [/^order\./, ['orders']],
  [/^phone_order\./, ['phone', 'orders']],
  [/^reservation\./, ['bookings']],
  [/^menu\.|^integration\.novaryq\.(import|menu)/, ['menu']],
];
export const topicsOf = (action: string): Topic[] => BY_ACTION.find(([start]) => start.test(action))?.[1] ?? [];
