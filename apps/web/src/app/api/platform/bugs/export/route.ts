/**
 * GET /api/platform/bugs/export: a zip for the super admin, one folder per report (report.md, report.json,
 * screenshot.jpg). ?id=<report> for one, or the list filters for the newest 50.
 */
import { NextRequest } from 'next/server';
import JSZip from 'jszip';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { bugPicture, bugReportMarkdown, bugWhere } from '@/server/bug-reports';
import { prisma } from '@/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const q = new URL(req.url).searchParams;
  const id = q.get('id');
  const rows = await prisma.bugReport.findMany({ where: id ? { id } : bugWhere(q), orderBy: { createdAt: 'desc' }, take: 50 });
  if (!rows.length) return Response.json({ error: 'No reports to download.' }, { status: 404 });
  const zip = new JSZip();
  for (const r of rows) {
    const folder = zip.folder(r.id)!;
    const { contact, screenshotRef, ...rest } = r;
    folder.file('report.md', bugReportMarkdown(r));
    folder.file('report.json', JSON.stringify({ ...rest, hasContact: Boolean(contact) }, null, 2));
    const picture = screenshotRef ? await bugPicture(screenshotRef) : null;
    if (picture) folder.file('screenshot.jpg', picture);
  }
  await audit('bug_report.export', { actorId: gate.user.id, actorRole: gate.user.role, entityType: 'BugReport', entityId: id, after: { reports: rows.map((r) => r.id) } });
  const body = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return new Response(body as BodyInit, {
    headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="bug-reports${id ? `-${rows[0]!.id}` : ''}.zip"`, 'Cache-Control': 'no-store' },
  });
}
