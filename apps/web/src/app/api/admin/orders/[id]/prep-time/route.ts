/**
 * POST /api/admin/orders/[id]/prep-time   Body: { addMinutes: 5 | 10 }
 *
 * The kitchen needs more time: moves Order.estimatedReadyAt, which the customer's order page shows.
 * A time that has already passed is extended from now, so the new one is never in the past.
 *
 * Auth: KITCHEN / ADMIN of the owning restaurant, or SUPER_ADMIN (C12 scope).
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { publish } from '@/server/realtime';
import { groupOrderChannel } from '@/server/group-scope';
import { parseOrJsonError } from '@/server/zod-helpers';
import { isCooking, PREP_MAX_MIN } from '@/lib/prep-time';
import { requireOwnedOrder, orderScopeWhere } from '../../_helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ addMinutes: z.union([z.literal(5), z.literal(10)]) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await requireOwnedOrder(id);
  if ('error' in scope) return scope.error;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;

  const order = await prisma.order.findFirst({
    where: orderScopeWhere(id, scope.scopeRestaurantId),
    select: {
      code: true, status: true, scheduledFor: true, estimatedReadyAt: true, branchId: true,
      branch: { select: { restaurantId: true, restaurant: { select: { parentId: true } } } },
    },
  });
  if (!order) return Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 });
  if (!isCooking(order)) {
    return Response.json({ error: 'You can add time only while the food is being prepared.', reason: 'not_cooking' }, { status: 409 });
  }

  const now = Date.now();
  const estimatedReadyAt = new Date(Math.max(order.estimatedReadyAt?.getTime() ?? 0, now) + body.addMinutes * 60_000);
  if (estimatedReadyAt.getTime() > now + PREP_MAX_MIN * 60_000) {
    return Response.json({ error: 'The food can be at most 2 hours away.', reason: 'too_long' }, { status: 409 });
  }
  // Only if nothing moved since we read it: another device may have added time or marked the food ready.
  const saved = await prisma.order.updateMany({
    where: { id, status: order.status, estimatedReadyAt: order.estimatedReadyAt },
    data: { estimatedReadyAt },
  });
  if (saved.count === 0) {
    return Response.json({ error: 'This order was just changed on another screen. Please check it and try again.', reason: 'changed' }, { status: 409 });
  }

  const event = { kind: 'eta' as const, orderId: id, readyAt: estimatedReadyAt.toISOString() };
  publish(`order:${id}`, event);
  publish(`branch:${order.branchId}:orders`, event);
  publish(groupOrderChannel(order.branch.restaurant.parentId ?? order.branch.restaurantId), event);
  await audit('order.prep_time', {
    actorId: scope.session.user.id,
    actorRole: scope.role,
    restaurantId: order.branch.restaurantId,
    entityType: 'Order',
    entityId: id,
    before: { estimatedReadyAt: order.estimatedReadyAt },
    after: { estimatedReadyAt, code: order.code },
  });
  return Response.json({ estimatedReadyAt });
}
