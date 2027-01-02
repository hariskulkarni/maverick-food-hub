/** GET /api/app/admin/riders/platform/[id]: one rider for the staff app. Papers, work history and the reason of a pause only for a super admin. */
import { NextRequest } from 'next/server';
import { requireCapabilityApi } from '@/server/api-auth';
import { loadRiderForStaff } from '@/server/platform-riders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('riders:read');
  if (gate instanceof Response) return gate;
  const rider = await loadRiderForStaff((await params).id, gate.user.role === 'SUPER_ADMIN');
  if (!rider) return Response.json({ error: 'Rider not found.' }, { status: 404 });
  return Response.json(rider, { headers: { 'Cache-Control': 'no-store' } });
}
