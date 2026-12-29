/**
 * GET /api/platform/rider-sos — all SOS alerts joined with rider name/phone.
 * Super-admin only. ACTIVE alerts surfaced first; filter by ?status.
 */
import { NextRequest } from 'next/server';
import { SosStatus } from '@prisma/client';
import { enumParam } from '@/server/http/validate';
import { requireCapabilityApi } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { serializeSos } from './_serializers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireCapabilityApi('riders:read');
  if (gate instanceof Response) return gate;
  const status = enumParam(SosStatus, req.nextUrl.searchParams.get('status'));

  const where: any = {};
  if (status) where.status = status;

  const alerts = await prisma.sosAlert.findMany({
    where,
    orderBy: [{ status: 'asc' }, { triggeredAt: 'desc' }],
    include: { rider: { include: { user: { select: { name: true, phone: true } } } } },
    take: 500,
  });

  // ACTIVE first regardless of enum ordering.
  const rows = alerts.map(serializeSos).sort((a, b) => {
    if (a.status === 'ACTIVE' && b.status !== 'ACTIVE') return -1;
    if (b.status === 'ACTIVE' && a.status !== 'ACTIVE') return 1;
    return new Date(b.triggeredAt).getTime() - new Date(a.triggeredAt).getTime();
  });

  return Response.json({ alerts: rows });
}
