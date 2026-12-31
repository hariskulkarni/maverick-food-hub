/** DELETE: switch a bug report key off. It stops working at once; the row stays as a record. */
import { NextRequest } from 'next/server';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { prisma } from '@/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const { count } = await prisma.bugReportKey.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!count) return Response.json({ error: 'This key is already off.' }, { status: 404 });
  await audit('bug_report_key.revoke', { actorId: gate.user.id, actorRole: gate.user.role, entityType: 'BugReportKey', entityId: id });
  return Response.json({ ok: true });
}
