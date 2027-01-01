/**
 * POST /api/platform/cod/:id/mark-collected
 * Body: { amount?: number; notes?: string }
 *
 * Marks a COD collection as fully or partially collected. If the collected
 * amount equals amountToCollect the status becomes COLLECTED; if it's less
 * it becomes PARTIAL_COLLECTED and the rider still owes the whole amount due.
 * 0 is refused: it would take the cash off the rider without settling it.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { COD_OPEN_STATUSES, CodActionBody, changeCod } from '@/server/rider-cod';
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

  const due = Number(before.amountToCollect);
  const collected = body.amount ?? due;
  if (collected <= 0 || collected > due) {
    return jsonError('Enter an amount above 0 and not more than the amount due.');
  }
  const status = collected === due ? 'COLLECTED' : 'PARTIAL_COLLECTED';

  const after = await changeCod(prisma, id, COD_OPEN_STATUSES, {
    amountCollected: collected as any,
    status,
    collectedAt: new Date(),
    notes: body.notes ?? before.notes
  });
  if (after instanceof Response) return after;

  await audit('cod.collect', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityId: id,
    before: { status: before.status, amountCollected: before.amountCollected, collectedAt: before.collectedAt },
    after:  { status: after.status,  amountCollected: after.amountCollected,  collectedAt: after.collectedAt },
    ipAddress: clientIp(req.headers)
  });

  return Response.json(after);
}
