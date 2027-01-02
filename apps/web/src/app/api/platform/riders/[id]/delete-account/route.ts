/**
 * POST /api/platform/riders/[id]/delete-account — complete a rider's own
 * deletion request. Super-admin only, irreversible, refused unless the rider
 * asked for it and nothing is outstanding.
 */
import { NextRequest } from 'next/server';
import { requireSuperAdminApi } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { deleteRiderAccount } from '@/server/rider-deletion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const profile = await prisma.riderProfile.findUnique({ where: { id }, select: { deletionRequestedAt: true } });
  if (!profile) return Response.json({ error: 'Rider not found.' }, { status: 404 });
  if (!profile.deletionRequestedAt) return Response.json({ error: 'This rider has not asked for deletion.' }, { status: 409 });

  const r = await deleteRiderAccount(id);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status });
  await audit('rider.deletion.complete', {
    actorId: gate.user.id, actorRole: gate.user.role, entityType: 'RiderProfile', entityId: id,
    after: { requestedAt: profile.deletionRequestedAt, filesLeft: r.filesLeft, openCases: r.openCases }, ipAddress: clientIp(req.headers) ?? null,
  });
  return Response.json(r);
}
