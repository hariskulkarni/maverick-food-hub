import { NextRequest } from 'next/server';
import { z } from 'zod';
import { OrderStatus } from '@prisma/client';
import type { CancelRefund } from '@/server/cancel-refund';
import { transitionOrder, OrderTransitionError } from '@/server/orders';
import { prisma } from '@/server/db';
import { parseOrJsonError } from '@/server/zod-helpers';
import { sourceForRole } from '@/server/dispatch/events';
import { PREP_MAX_MIN } from '@/lib/prep-time';
import { requireOwnedOrder, orderScopeWhere } from '../../_helpers';
import { staffTransitionError, afterRestaurantCancel, mustHaveNoRider } from '../../_staff-transition';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ status: z.nativeEnum(OrderStatus), note: z.string().max(500).optional(), prepMinutes: z.number().int().min(5).max(PREP_MAX_MIN).optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // C12: role gate + tenant ownership. Cross-tenant id → 404, never a transition.
  const scope = await requireOwnedOrder(id);
  if ('error' in scope) return scope.error;
  const session = scope.session;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;

  const order = await prisma.order.findFirst({
    where: orderScopeWhere(id, scope.scopeRestaurantId),
    select: { status: true, fulfillmentType: true, assignment: { select: { status: true } } },
  });
  if (!order) return Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 });

  // P0-3: staff may only drive operational targets; the role in the order's
  // restaurant (not the global role) decides who may cancel.
  const denied = staffTransitionError(order, body.status, scope.role);
  if (denied) return Response.json({ error: denied.error, reason: 'illegal_transition' }, { status: denied.status });

  try {
    const wasAlready = order.status === body.status;
    let o = await transitionOrder(id, body.status, {
      actorId: session?.user.id,
      note: body.note,
      prepMinutes: body.prepMinutes,
      // The rights above were decided on this status and on no rider having the order.
      ...(body.status === OrderStatus.CANCELLED_BY_RESTAURANT && !wasAlready ? { from: order.status } : {}),
      ...(mustHaveNoRider(order, body.status) ? { from: order.status, noActiveRider: true } : {}),
      scopeRestaurantId: scope.scopeRestaurantId ?? undefined,
      eventSource: sourceForRole((session?.user as { role?: string } | undefined)?.role)
    });
    let refund: CancelRefund = 'NONE';
    if (body.status === OrderStatus.CANCELLED_BY_RESTAURANT && !wasAlready) {
      // P1-11: a captured payment must not be stranded in a terminal cancel.
      refund = await afterRestaurantCancel(id, session?.user.id, body.note);
      if (refund !== 'NONE') o = await prisma.order.findUniqueOrThrow({ where: { id } });
    }
    // DTO only — never the raw row (the idempotent path carries the customer relation).
    return Response.json({ id: o.id, code: o.code, status: o.status, refund, estimatedReadyAt: o.estimatedReadyAt });
  } catch (e) {
    if (e instanceof OrderTransitionError) {
      return Response.json(
        { error: e.message, reason: 'illegal_transition' },
        { status: 400 }
      );
    }
    throw e;
  }
}
