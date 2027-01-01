/**
 * POST /api/platform/cod/:id/reconcile
 * Body: { amount?: number; notes?: string }
 *
 * Final settlement — money has hit the company bank account; record who
 * reconciled and when.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { COD_OPEN_STATUSES, changeCod } from '@/server/rider-cod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { clientIp } from '@/server/http/client-ip';

const Body = z.object({
  amount: z.number().min(0).optional(),
  notes: z.string().optional()
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const body = Body.parse(await req.json().catch(() => ({})));

  const before = await prisma.codCollection.findUnique({ where: { id }, include: { rider: { select: { riderType: true } } } });
  if (!before) return new Response('Not found', { status: 404 });
  // RECONCILED means the cash is in Flavrly's bank, and settlement then pays it to the restaurant.
  if (before.rider.riderType === 'DEDICATED') {
    return new Response("this is the restaurant's own rider, so the cash goes to the restaurant, not Flavrly. Use Waive to clear it.", { status: 409 });
  }

  const after = await changeCod(prisma, id, COD_OPEN_STATUSES, {
    status: 'RECONCILED',
    amountCollected: (body.amount ?? before.amountCollected ?? before.amountToCollect) as any,
    reconciledAt: new Date(),
    reconciledBy: session?.user?.id ?? null,
    notes: body.notes ?? before.notes
  });
  if (after instanceof Response) return after;

  await audit('cod.reconcile', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityId: id,
    before: { status: before.status, reconciledAt: before.reconciledAt, reconciledBy: before.reconciledBy },
    after:  { status: after.status,  reconciledAt: after.reconciledAt,  reconciledBy: after.reconciledBy },
    ipAddress: clientIp(req.headers)
  });

  return Response.json(after);
}
