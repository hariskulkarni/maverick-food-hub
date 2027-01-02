/**
 * Authorization for realtime (SSE + polling) channel subscriptions.
 *
 * Channels carry sensitive, tenant-scoped data (order status/location, the
 * kitchen order feed, live rider positions). Before this gate, ANY caller who
 * knew (or guessed) a channel name could subscribe to it. `authorizeRealtimeChannel`
 * enforces, per channel:
 *
 *   order:{orderId}                 → the owning customer, the assigned rider,
 *                                     an ADMIN/KITCHEN of the order's restaurant,
 *                                     or a SUPER_ADMIN.
 *   branch:{branchId}:orders        → ADMIN/KITCHEN of that branch's restaurant,
 *                                     or SUPER_ADMIN.
 *   branch:{branchId}:riders        → ADMIN of that branch's restaurant, or SUPER_ADMIN.
 *   group:{rootId}:orders           → ADMIN/KITCHEN whose accessible group root is
 *                                     rootId, or SUPER_ADMIN. (Primary orders feed.)
 *   group:{rootId}:changes          → the same people as group:{rootId}:orders.
 *   rider:{riderId}[:*]             → that rider, or SUPER_ADMIN.
 *   platform:riders, platform:changes → platform roles holding ops:read.
 *
 * Lives outside realtime.ts (kept dependency-light) because this needs Prisma +
 * the tenancy helpers. Kept lazy/awaitable so callers can `return 403` cleanly.
 */
import { Role } from '@prisma/client';
import { prisma } from './db';
import { accessibleSet } from './tenancy';
import { can } from './permissions';

export interface RealtimeUser {
  id: string;
  role: Role;
}

/**
 * The channels behind the name `changes`: what the screens of this login wait for. Empty for a login limited to some
 * branches, because the feed of a group speaks of every branch.
 */
export async function changesChannels(user: RealtimeUser): Promise<string[]> {
  if (user.role !== Role.ADMIN) return ['platform:changes'];
  const mine = [...(await accessibleSet(user.id)).values()].filter((e) => e.role === Role.ADMIN && !e.branchIds);
  return [...new Set(mine.map((e) => `group:${e.restaurant.parentId ?? e.restaurant.id}:changes`))];
}

/** Resolve whether `user` may subscribe to `channel`. Deny-by-default. */
export async function authorizeRealtimeChannel(
  user: RealtimeUser | null | undefined,
  channel: string
): Promise<boolean> {
  if (!user || !channel) return false;

  // Super admins see the whole platform.
  if (user.role === Role.SUPER_ADMIN) return true;

  // Platform firehose — same capability as the live map page.
  if (channel === 'platform:riders' || channel === 'platform:changes') return can(user.role, 'ops:read');

  // ── order:{orderId} ───────────────────────────────────────────────────────
  if (channel.startsWith('order:')) {
    const orderId = channel.slice('order:'.length);
    if (!orderId) return false;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        customerId: true,
        branchId: true,
        assignment: { select: { rider: { select: { userId: true } } } },
      },
    });
    if (!order) return false;
    if (user.role === Role.CUSTOMER) return order.customerId === user.id;
    if (user.role === Role.RIDER) return order.assignment?.rider?.userId === user.id;
    if (user.role === Role.ADMIN || user.role === Role.KITCHEN) {
      const branch = await prisma.branch.findUnique({
        where: { id: order.branchId },
        select: { restaurantId: true },
      });
      if (!branch) return false;
      const entry = (await accessibleSet(user.id)).get(branch.restaurantId);
      return !!entry && (entry.branchIds?.includes(order.branchId) ?? true);
    }
    return false;
  }

  // ── branch:{branchId}:orders | branch:{branchId}:riders ───────────────────
  if (channel.startsWith('branch:')) {
    const [branchId, sub] = channel.slice('branch:'.length).split(':');
    if (!branchId || !sub) return false;
    if (user.role !== Role.ADMIN && user.role !== Role.KITCHEN) return false;
    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
      select: { restaurantId: true },
    });
    if (!branch) return false;
    const entry = (await accessibleSet(user.id)).get(branch.restaurantId);
    if (!entry) return false;
    if (sub === 'riders') return entry.role === Role.ADMIN; // ops view: admin only
    if (sub === 'orders') return entry.branchIds?.includes(branchId) ?? true; // admin or kitchen of that branch
    return false;
  }

  // ── group:{rootId}:orders (the primary group-wide orders feed) ────────────
  if (channel.startsWith('group:')) {
    const [rootId, sub] = channel.slice('group:'.length).split(':');
    if (!rootId || (sub !== 'orders' && sub !== 'changes')) return false;
    if (user.role !== Role.ADMIN && user.role !== Role.KITCHEN) return false;
    for (const e of (await accessibleSet(user.id)).values()) {
      if (e.branchIds) continue; // this channel carries the orders of every branch
      const groupRoot = e.restaurant.parentId ?? e.restaurant.id;
      if (groupRoot === rootId || e.restaurant.id === rootId) return true;
    }
    return false;
  }

  // ── rider:{riderId}[:location|:batch-invitation] ──────────────────────────
  if (channel.startsWith('rider:')) {
    const riderId = channel.slice('rider:'.length).split(':')[0];
    if (!riderId) return false;
    if (user.role !== Role.RIDER) return false;
    const profile = await prisma.riderProfile.findUnique({
      where: { id: riderId },
      select: { userId: true },
    });
    return !!profile && profile.userId === user.id;
  }

  // Unknown channel shape — deny by default.
  return false;
}
