/**
 * POST /api/platform/cod/:id/mark-mismatch
 * Body: { amount: number; notes?: string }
 *
 * Flags a COD collection as MISMATCH (rider deposited wrong amount). The
 * `amount` is what Flavrly received; the rest stays counted as cash the rider owes
 * (codCashOwed) until the record is reconciled or waived.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { COD_OPEN_STATUSES, CodActionBody, changeCod, paidAtDoor } from '@/server/rider-cod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { parseOrJsonError } from '@/server/zod-helpers';
import { auth } from '@/server/auth';
import { clientIp } from '@/server/http/client-ip';
import { jsonError } from '@/server/http/validate';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const body = parseOrJsonError(CodActionBody, await req.json().catch(() => ({})));
  if (body instanceof Response) return body;

  const before = await prisma.codCollection.findUnique({ where: { id } });
  if (!before) return new Response('Not found', { status: 404 });

  if (paidAtDoor(before)) {
    return jsonError('This order was paid online, so the rider has no cash from it. Use Reconcile.', 409);
  }
  if (body.amount === undefined) return jsonError('Enter the amount that Flavrly received.');
  if (body.amount === Number(before.amountToCollect)) {
    return jsonError('This is the full amount due, so there is no mismatch. Use Reconcile.', 409);
  }

  const after = await changeCod(prisma, id, COD_OPEN_STATUSES, {
    status: 'MISMATCH',
    amountCollected: body.amount as any,
    notes: body.notes ?? before.notes,
    collectedAt: before.collectedAt ?? new Date()
  });
  if (after instanceof Response) return after;

  await audit('cod.reconcile', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityId: id,
    before: { status: before.status, amountCollected: before.amountCollected },
    after:  { status: after.status,  amountCollected: after.amountCollected, reason: 'MISMATCH' },
    ipAddress: clientIp(req.headers)
  });

  return Response.json(after);
}
