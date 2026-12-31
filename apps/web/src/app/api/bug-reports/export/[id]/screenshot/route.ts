/** GET /api/bug-reports/export/[id]/screenshot: one report's picture, with the same key as the list. */
import { NextRequest } from 'next/server';
import { audit } from '@/server/audit';
import { bugPicture } from '@/server/bug-reports';
import { prisma } from '@/server/db';
import { requireBugKey } from '../../key';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const key = await requireBugKey(req);
  if (key instanceof Response) return key;
  const { id } = await params;
  const row = await prisma.bugReport.findUnique({ where: { id }, select: { screenshotRef: true } });
  const data = row?.screenshotRef ? await bugPicture(row.screenshotRef) : null;
  if (!data) return Response.json({ error: 'No picture.' }, { status: 404 });
  await audit('bug_report.api_read', { actorId: key.createdById, actorRole: 'API_KEY', entityType: 'BugReportKey', entityId: key.id, after: { picture: id } });
  return new Response(new Uint8Array(data), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } });
}
