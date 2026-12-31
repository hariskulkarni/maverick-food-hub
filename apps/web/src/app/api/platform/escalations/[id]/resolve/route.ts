/**
 * POST /api/platform/escalations/[id]/resolve
 * Marks an OrderEscalation as RESOLVED, stamps resolvedAt/resolvedBy.
 * Needs ops:write. Optional ?note=... captured in the audit entry.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireCapabilityApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { clientIp } from '@/server/http/client-ip';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('ops:write');
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const note = new URL(req.url).searchParams.get('note') ?? undefined;

  const before = await prisma.orderEscalation.findUnique({
    where: { id },
    select: { id: true, orderId: true, status: true, type: true, severity: true, resolvedAt: true, resolvedBy: true }
  });
  if (!before) return new Response('Not found', { status: 404 });

  const updated = await prisma.orderEscalation.update({
    where: { id },
    data: {
      status: 'RESOLVED',
      resolvedAt: new Date(),
      resolvedBy: session?.user?.id ?? null
    }
  });

  await audit('order.escalation.resolve', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'OrderEscalation',
    entityId: id,
    before,
    after: { status: updated.status, resolvedAt: updated.resolvedAt, resolvedBy: updated.resolvedBy, note },
    ipAddress: clientIp(req.headers)
  });

  return Response.json({ ok: true, escalation: updated });
}
