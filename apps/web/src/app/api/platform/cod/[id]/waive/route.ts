/**
 * POST /api/platform/cod/:id/waive
 * Body: { amount?: number; notes?: string }
 *
 * Writes off the COD owed (e.g., refunded order, exceptional case). The
 * `notes` field should explain why — it shows in audit trail.
 */
import { NextRequest } from 'next/server';
import { paidTwice } from '@/lib/checkout-helpers';
import { prisma } from '@/server/db';
import { COD_CASH_HELD_STATUSES, CodActionBody, changeCod, withRestaurantHasCash } from '@/server/rider-cod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { parseOrJsonError } from '@/server/zod-helpers';
import { auth } from '@/server/auth';
import { clientIp } from '@/server/http/client-ip';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const body = parseOrJsonError(CodActionBody, await req.json().catch(() => ({})));
  if (body instanceof Response) return body;

  const found = await prisma.codCollection.findUnique({
    where: { id },
    include: { rider: { select: { riderType: true } }, order: { select: { status: true, paymentMethod: true, total: true, payments: true, refunds: { select: { status: true } } } } },
  });
  if (!found) return new Response('Not found', { status: 404 });
  const { order, rider, ...before } = found;
  const notes = body.notes ?? before.notes;
  // The customer paid twice and the online payment went back, so this cash pays for the order. Waived, nothing would.
  const twice = paidTwice({ ...order, codCollection: before }) > 0;
  if (order.status === 'DELIVERED' && twice && order.refunds.some((r) => r.status !== 'FAILED')) {
    return new Response('the online payment of this order was already returned, so this cash pays for the order. Use Reconcile once Flavrly has the cash. If the restaurant’s own rider has it, leave it as it is.', { status: 409 });
  }

  const after = await changeCod(prisma, id, COD_CASH_HELD_STATUSES, {
    status: 'WAIVED',
    amountCollected: (body.amount ?? before.amountCollected ?? 0) as any,
    reconciledAt: new Date(),
    reconciledBy: session?.user?.id ?? null,
    // Paid twice: waiving says that the cash went back to the customer.
    notes: rider.riderType === 'DEDICATED' && !twice ? withRestaurantHasCash(notes) : notes
  });
  if (after instanceof Response) return after;

  await audit('cod.waive', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityId: id,
    before: { status: before.status, amountToCollect: before.amountToCollect, amountCollected: before.amountCollected, notes: before.notes },
    after:  { status: after.status,  amountCollected: after.amountCollected, notes: after.notes },
    ipAddress: clientIp(req.headers)
  });

  return Response.json(after);
}
