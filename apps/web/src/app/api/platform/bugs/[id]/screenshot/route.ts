/** GET: the picture of one bug report, super admin only. */
import { NextRequest } from 'next/server';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { bugPicture } from '@/server/bug-reports';
import { prisma } from '@/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const row = await prisma.bugReport.findUnique({ where: { id }, select: { screenshotRef: true } });
  const data = row?.screenshotRef ? await bugPicture(row.screenshotRef) : null;
  if (!data) return Response.json({ error: 'No picture.' }, { status: 404 });
  await audit('bug_report.picture', { actorId: gate.user.id, actorRole: gate.user.role, entityType: 'BugReport', entityId: id });
  return new Response(new Uint8Array(data), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } });
}
