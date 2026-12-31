/** One bug report for the super admin. Opening it is written to the audit log, because it can show personal data. */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { BUG_STATUSES } from '@/lib/bug-report';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { bugReportMarkdown } from '@/server/bug-reports';
import { prisma } from '@/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: 'Report not found.' }, { status: 404 });

export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const row = await prisma.bugReport.findUnique({ where: { id } });
  if (!row) return notFound();
  const [user, restaurant] = await Promise.all([
    row.userId ? prisma.user.findUnique({ where: { id: row.userId }, select: { name: true } }) : null,
    row.restaurantId ? prisma.restaurant.findUnique({ where: { id: row.restaurantId }, select: { name: true } }) : null,
  ]);
  await audit('bug_report.view', { actorId: gate.user.id, actorRole: gate.user.role, entityType: 'BugReport', entityId: id });
  const { screenshotRef, ...report } = row;
  return Response.json(
    { ...report, hasPicture: Boolean(screenshotRef), userName: user?.name ?? null, restaurantName: restaurant?.name ?? null, markdown: bugReportMarkdown(row) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

const Patch = z.object({ status: z.enum(BUG_STATUSES).optional(), notes: z.string().trim().max(4000).optional() }).strict();

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const body = Patch.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'Choose a status or write a note of up to 4,000 characters.' }, { status: 400 });
  const before = await prisma.bugReport.findUnique({ where: { id }, select: { status: true, notes: true } });
  if (!before) return notFound();
  const after = await prisma.bugReport.update({ where: { id }, data: body.data, select: { status: true, notes: true } });
  // The audit log is never deleted, so it says that the note changed and not what it says.
  await audit('bug_report.update', {
    actorId: gate.user.id, actorRole: gate.user.role, entityType: 'BugReport', entityId: id,
    before: { status: before.status }, after: { status: after.status, noteChanged: before.notes !== after.notes },
  });
  return Response.json(after);
}
