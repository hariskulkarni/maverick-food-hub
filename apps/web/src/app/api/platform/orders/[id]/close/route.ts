/**
 * POST /api/platform/orders/[id]/close   { action, reason }
 *
 * Flavrly support ends an order that is stuck: CANCEL any order that was not delivered (a paid one is
 * refunded the same way as a restaurant cancellation), or mark it DELIVERED when the food reached the
 * customer but the rider could not finish it in the app. Super-admin only; who, when and why are kept on
 * the order's timeline.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { OrderStatus } from '@prisma/client';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { refundAfterRestaurantCancel, type CancelRefund } from '@/server/cancel-refund';
import { resolveOrderEscalations } from '@/server/escalations';
import { transitionOrder, OrderTransitionError } from '@/server/orders';
import { prisma } from '@/server/db';
import { clientIp } from '@/server/http/client-ip';
import { parseOrJsonError } from '@/server/zod-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ action: z.enum(['CANCEL', 'DELIVERED']), reason: z.string().trim().min(3).max(300) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;

  const before = await prisma.order.findUnique({ where: { id }, select: { status: true } });
  if (!before) return Response.json({ error: 'Order not found.' }, { status: 404 });
  const next = body.action === 'CANCEL' ? OrderStatus.CANCELLED_BY_ADMIN : OrderStatus.DELIVERED;
  if (before.status === next) return Response.json({ error: 'This order is already closed.' }, { status: 409 });
  try {
    await transitionOrder(id, next, { from: before.status, actorId: gate.user.id, note: body.reason });
  } catch (e) {
    if (!(e instanceof OrderTransitionError)) throw e;
    return Response.json({ error: `This order cannot be ${body.action === 'CANCEL' ? 'cancelled' : 'marked delivered'} from its current stage. Refresh and check its status.` }, { status: 409 });
  }
  await audit(body.action === 'CANCEL' ? 'order.cancel' : 'order.force_deliver', {
    actorId: gate.user.id,
    actorRole: gate.user.role,
    entityType: 'Order',
    entityId: id,
    before: { status: before.status },
    after: { status: next, reason: body.reason },
    ipAddress: clientIp(req.headers)
  });
  let refund: CancelRefund = 'NONE';
  if (body.action === 'CANCEL') refund = await refundAfterRestaurantCancel(id, gate.user.id);
  await resolveOrderEscalations(id, gate.user.id);
  return Response.json({ ok: true, refund });
}
