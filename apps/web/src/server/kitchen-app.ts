/** What the Flavrly Kitchen app asks: who it works for, and what it must ring for. */
import { OrderEventType, OrderStatus, Role } from '@prisma/client';
import type { Session } from 'next-auth';
import { AUTO_ACCEPT_NOTE } from '@/lib/order-actions';
import { kitchenSettingsOf, type KitchenSettings } from '@/lib/kitchen-settings';
import { notApproved } from '@/lib/onboarding/approval';
import { isCooking } from '@/lib/prep-time';
import { forbidden, unauthenticated } from './api-auth';
import { auth } from './auth';
import { STAFF_BRANCH_ORDER } from './branch-pause';
import { prisma } from './db';
import { appSessionEnd, KITCHEN_APP_CLIENT, NOT_A_KITCHEN_LOGIN } from './sessions';
import { accessibleSet } from './tenancy';

export const noStore = (body: unknown) => Response.json(body, { headers: { 'Cache-Control': 'no-store' } });

/** The session of a kitchen login, or the answer to everybody else. */
export async function requireKitchen(): Promise<Session | Response> {
  const session = await auth();
  if (!session?.user) return unauthenticated();
  return session.user.role === Role.KITCHEN ? session : forbidden(NOT_A_KITCHEN_LOGIN);
}

export interface KitchenScope {
  restaurants: { id: string; name: string; branches: { id: string; name: string }[] }[];
  branchIds: string[];
  /** What the kitchen calls each branch; with the restaurant when the login works for several. */
  branchName: Record<string, string>;
  settings: KitchenSettings;
}

/** The same restaurants and branches as the board (tenancy.ts accessibleOrderScope), read once. Null: none that is open for work. */
export async function kitchenScope(userId: string): Promise<KitchenScope | null> {
  const entries = [...(await accessibleSet(userId)).values()].filter((e) => !notApproved(e.restaurant));
  if (!entries.length) return null;
  const rows = await prisma.branch.findMany({
    where: { restaurantId: { in: entries.map((e) => e.restaurant.id) } },
    select: { id: true, name: true, restaurantId: true },
    orderBy: STAFF_BRANCH_ORDER,
  });
  const restaurants = entries.map(({ restaurant: r, branchIds }) => ({
    id: r.id,
    name: r.name,
    branches: rows.filter((b) => b.restaurantId === r.id && (branchIds?.includes(b.id) ?? true)).map(({ id, name }) => ({ id, name })),
  }));
  const all = entries.map((e) => kitchenSettingsOf(e.restaurant.storefrontConfig));
  return {
    restaurants,
    branchIds: restaurants.flatMap((r) => r.branches.map((b) => b.id)),
    branchName: Object.fromEntries(restaurants.flatMap((r) => r.branches.map((b) => [b.id, restaurants.length > 1 ? `${r.name}, ${b.name}` : b.name]))),
    // One tablet rings for all of them, so a restaurant that wants no sound must not silence another.
    settings: all.find((s) => s.sounds.newOrder.on) ?? all[0],
  };
}

/** When the long stay of this tablet ends; null in a browser. */
export async function tabletEnds(sid: string | undefined): Promise<string | null> {
  const row = sid ? await prisma.userSession.findUnique({ where: { id: sid }, select: { client: true, createdAt: true, signedInAt: true, usedAt: true, lastSeenAt: true } }) : null;
  return row?.client === KITCHEN_APP_CLIENT ? appSessionEnd(row).toISOString() : null;
}

export interface WaitingOrder { id: string; number: string; type: string; items: number; placedAt: string; branch: string }
export interface KitchenEvent { id: string; kind: 'new' | 'cancelled' | 'riderArrived' | 'late' | 'changed'; orderId: string; number: string; at: string; text: string }

/** An event may be written just before an answer that cannot see it yet. The app rings once per id. */
const OVERLAP_MS = 30_000;
/** Older news is no reason for an alarm: the board shows how things are. */
const LOOK_BACK_MS = 10 * 60_000;
const KINDS = { [OrderEventType.ACCEPTED]: 'new', [OrderEventType.CANCELLED]: 'cancelled', [OrderEventType.ARRIVED_RESTAURANT]: 'riderArrived' } as const;
/** What changes an order after it was placed (prep-time/route.ts, freebie/route.ts). */
const CHANGES = ['order.prep_time', 'order.freebie'];
const TEXT = {
  new: (n: string) => `New order ${n}. It was accepted automatically.`,
  cancelled: (n: string) => `Order ${n} was cancelled. Stop cooking it.`,
  riderArrived: (n: string) => `The rider for order ${n} is here.`,
  late: (n: string) => `Order ${n} is late.`,
  changed: (n: string) => `Order ${n} has changed.`,
};

/**
 * `waiting` is the "New" column of the board, always complete: what rings must not depend on one answer that got lost.
 * An online order comes to it only once it is paid (PAYMENT_PENDING before that). No names, phones or addresses: this
 * shows on a lock screen.
 */
export async function loadKitchenAlerts(userId: string, scope: KitchenScope, since: Date | null, now = new Date()): Promise<{ waiting: WaitingOrder[]; events: KitchenEvent[] }> {
  const branchId = { in: scope.branchIds };
  const from = new Date(Math.max(+(since ?? now) - OVERLAP_MS, +now - LOOK_BACK_MS));
  const [waiting, late, news, changes] = await Promise.all([
    prisma.order.findMany({
      where: { branchId, status: OrderStatus.RECEIVED },
      select: { id: true, code: true, fulfillmentType: true, placedAt: true, branchId: true, items: { select: { quantity: true } } },
      orderBy: { placedAt: 'asc' },
    }),
    since ? prisma.order.findMany({
      where: { branchId, status: { in: [OrderStatus.ACCEPTED, OrderStatus.PREPARING] }, estimatedReadyAt: { gt: from, lte: now } },
      select: { id: true, code: true, status: true, scheduledFor: true, estimatedReadyAt: true },
    }) : [],
    // Of all restaurants, but only some minutes of it, by its index on type and time.
    since ? prisma.orderEvent.findMany({
      where: { type: { in: Object.keys(KINDS) as (keyof typeof KINDS)[] }, at: { gt: from } },
      select: { id: true, orderId: true, type: true, at: true, actorId: true, meta: true },
    }) : [],
    since ? prisma.auditLog.findMany({
      where: { action: { in: CHANGES }, createdAt: { gt: from } },
      select: { id: true, entityId: true, actorId: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }) : [],
  ]);
  const wanted = news.filter((e) =>
    e.type === OrderEventType.ACCEPTED ? (e.meta as { note?: unknown } | null)?.note === AUTO_ACCEPT_NOTE
    : e.type === OrderEventType.CANCELLED ? e.actorId !== userId // this kitchen refused it itself
    : true);
  const orders = wanted.length
    ? await prisma.order.findMany({
        // Cancelled before it was paid: the kitchen never knew of it.
        where: { id: { in: wanted.map((e) => e.orderId) }, branchId, statusEvents: { some: { status: OrderStatus.RECEIVED } } },
        select: { id: true, code: true },
      })
    : [];
  // One per order, the last: two taps on "+5 min" are one piece of news. Not what this kitchen did itself.
  const changed = new Map(changes.filter((c) => c.entityId && c.actorId !== userId).map((c) => [c.entityId!, c]));
  const cooking = changed.size
    ? await prisma.order.findMany({
        where: { id: { in: [...changed.keys()] }, branchId, status: { in: [OrderStatus.RECEIVED, OrderStatus.ACCEPTED, OrderStatus.PREPARING] } },
        select: { id: true, code: true },
      })
    : [];
  const codes = new Map(orders.map((o) => [o.id, o.code]));
  const event = (id: string, kind: KitchenEvent['kind'], orderId: string, number: string, at: Date): KitchenEvent => ({ id, kind, orderId, number, at: at.toISOString(), text: TEXT[kind](number) });
  return {
    waiting: waiting.map((o) => ({
      id: o.id, number: o.code, type: o.fulfillmentType, items: o.items.reduce((n, i) => n + i.quantity, 0), placedAt: o.placedAt.toISOString(), branch: scope.branchName[o.branchId] ?? '',
    })),
    events: [
      ...wanted.flatMap((e) => { const code = codes.get(e.orderId); return code ? [event(e.id, KINDS[e.type as keyof typeof KINDS], e.orderId, code, e.at)] : []; }),
      ...cooking.map((o) => { const c = changed.get(o.id)!; return event(c.id, 'changed', o.id, o.code, c.createdAt); }),
      ...late.filter(isCooking).map((o) => event(`late-${o.id}-${+o.estimatedReadyAt!}`, 'late', o.id, o.code, o.estimatedReadyAt!)),
    ].sort((a, b) => a.at.localeCompare(b.at)),
  };
}
