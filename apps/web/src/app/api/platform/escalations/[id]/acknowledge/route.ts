/**
 * POST /api/platform/escalations/[id]/acknowledge
 * Marks an OrderEscalation as ACKNOWLEDGED. Needs ops:write.
 * Optional ?note=... captured in the audit entry.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireCapabilityApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { clientIp } from '@/server/http/client-ip';
import { jsonError } from '@/server/http/validate';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('ops:write');
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const note = new URL(req.url).searchParams.get('note') ?? undefined;

  const before = await prisma.orderEscalation.findUnique({
    where: { id },
    select: { id: true, orderId: true, status: true, type: true, severity: true }
  });
  if (!before) return new Response('Not found', { status: 404 });

  // Only an open alert: a solved one must not become active again from an old tab.
  const { count } = await prisma.orderEscalation.updateMany({ where: { id, status: 'OPEN' }, data: { status: 'ACKNOWLEDGED' } });
  if (!count) return jsonError('This alert is already acknowledged or solved. Refresh the page.', 409);
  const updated = await prisma.orderEscalation.findUniqueOrThrow({ where: { id } });

  await audit('order.escalation.acknowledge', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'OrderEscalation',
    entityId: id,
    before,
    after: { status: updated.status, note },
    ipAddress: clientIp(req.headers)
  });

  return Response.json({ ok: true, escalation: updated });
}
