/**
 * POST /api/platform/rider-sos/[id]/acknowledge — "I am handling this".
 * Stops the repeated alerts and tells the rider's app a person has seen it.
 * First acknowledgement wins; repeating it is a no-op.
 */
import { NextRequest } from 'next/server';
import { requireCapabilityApi } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { serializeSos } from '../../_serializers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('riders:write');
  if (gate instanceof Response) return gate;
  const { id } = await params;

  const won = await prisma.sosAlert.updateMany({
    where: { id, status: 'ACTIVE', acknowledgedAt: null },
    data: { acknowledgedAt: new Date(), acknowledgedById: gate.user.id },
  });
  const alert = await prisma.sosAlert.findUnique({
    where: { id },
    include: { rider: { include: { user: { select: { name: true, phone: true } } } } },
  });
  if (!alert) return new Response('SOS alert not found', { status: 404 });

  if (won.count === 1) {
    await audit('rider.sos.acknowledge', {
      actorId: gate.user.id,
      actorRole: gate.user.role,
      entityType: 'SosAlert',
      entityId: id,
      after: { rounds: alert.alertRounds },
      ipAddress: clientIp(req.headers) ?? null,
      userAgent: req.headers.get('user-agent') ?? null,
    });
  }
  return Response.json({ alert: serializeSos(alert) });
}
