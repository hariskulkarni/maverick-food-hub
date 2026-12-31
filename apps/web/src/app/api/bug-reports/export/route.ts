/**
 * GET /api/bug-reports/export: bug reports for a script, with a key made on /platform/bugs.
 *   Authorization: Bearer flbug_…   ?status=NEW ?since=<ISO time> ?after=<id> (50 a page, oldest first)
 * Read only: the key opens nothing else, and no contact details are in the answer.
 */
import { NextRequest } from 'next/server';
import { audit } from '@/server/audit';
import { BUG_EXPORT_NOTICE, bugReportMarkdown, bugWhere } from '@/server/bug-reports';
import { prisma } from '@/server/db';
import { requireBugKey } from './key';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PAGE = 50;

export async function GET(req: NextRequest) {
  const key = await requireBugKey(req);
  if (key instanceof Response) return key;
  const q = new URL(req.url).searchParams;
  const after = q.get('after');
  const rows = await prisma.bugReport.findMany({
    where: { AND: [bugWhere(q), after ? { id: { gt: after } } : {}] }, orderBy: { id: 'asc' }, take: PAGE,
  });
  await audit('bug_report.api_read', { actorId: key.createdById, actorRole: 'API_KEY', entityType: 'BugReportKey', entityId: key.id, after: { reports: rows.map((r) => r.id) } });
  return Response.json(
    {
      notice: BUG_EXPORT_NOTICE,
      reports: rows.map((r) => {
        const { contact, screenshotRef, ...rest } = r;
        return { ...rest, hasContact: Boolean(contact), hasPicture: Boolean(screenshotRef), markdown: bugReportMarkdown(r) };
      }),
      next: rows.length === PAGE ? rows.at(-1)!.id : null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
