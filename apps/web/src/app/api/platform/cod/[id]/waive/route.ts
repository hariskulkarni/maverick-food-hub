/**
 * POST /api/platform/cod/:id/waive
 * Body: { amount?: number; notes?: string }
 *
 * Writes off the COD owed (e.g., refunded order, exceptional case). The
 * `notes` field should explain why — it shows in audit trail.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { paidTwice } from '@/lib/checkout-helpers';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { clientIp } from '@/server/http/client-ip';
import { parseOrJsonError } from '@/server/zod-helpers';

const Body = z.object({
  amount: z.number().min(0).optional(),
  notes: z.string().optional()
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const body = parseOrJsonError(Body, await req.json().catch(() => ({})));
  if (body instanceof Response) return body;

  const found = await prisma.codCollection.findUnique({
    where: { id },
    include: { order: { select: { status: true, paymentMethod: true, total: true, payments: true, refunds: { select: { status: true } } } } },
  });
  if (!found) return new Response('Not found', { status: 404 });
  const { order, ...before } = found;
  // The customer paid twice and the online payment went back, so this cash pays for the order. Waived, nothing would.
  if (order.status === 'DELIVERED' && paidTwice({ ...order, codCollection: before }) > 0 && order.refunds.some((r) => r.status !== 'FAILED')) {
    return new Response('the online payment of this order was already returned, so this cash pays for the order. Use Reconcile once Flavrly has the cash. If the restaurant’s own rider has it, leave it as it is.', { status: 409 });
  }

  const after = await prisma.codCollection.update({
    where: { id },
    data: {
      status: 'WAIVED',
      amountCollected: (body.amount ?? before.amountCollected ?? 0) as any,
      reconciledAt: new Date(),
      reconciledBy: session?.user?.id ?? null,
      notes: body.notes ?? before.notes
    }
  });

  await audit('cod.waive', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityId: id,
    before: { status: before.status, amountToCollect: before.amountToCollect, notes: before.notes },
    after:  { status: after.status,  notes: after.notes },
    ipAddress: clientIp(req.headers)
  });

  return Response.json(after);
}
