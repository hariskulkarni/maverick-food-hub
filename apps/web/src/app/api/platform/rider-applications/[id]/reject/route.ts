import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { requestMeta } from '@/server/http/client-ip';
import { parseOrJsonError } from '@/server/zod-helpers';

const Body = z.object({ reason: z.string().max(500).optional() }).optional();

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const { id } = await params;
  const body = parseOrJsonError(Body, await req.json().catch(() => undefined));
  if (body instanceof Response) return body;
  // Same rule as approve: only a pending application can be decided.
  const done = await prisma.riderApplication.updateMany({
    where: { id, status: 'PENDING' },
    data: { status: 'REJECTED', reviewedAt: new Date(), reviewedById: session.user.id, rejectedReason: body?.reason }
  });
  if (done.count === 0) return new Response('Not found or already reviewed', { status: 409 });
  await audit('rider.application.reject', {
    actorId: session.user.id,
    actorRole: session.user.role,
    entityType: 'RiderApplication',
    entityId: id,
    ...requestMeta(req.headers),
    after: { reason: body?.reason ?? null },
  });
  return Response.json({ ok: true });
}
