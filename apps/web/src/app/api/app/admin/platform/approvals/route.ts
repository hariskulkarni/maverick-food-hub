/** GET: the approval queue of /platform/approvals for the staff app. Deciding is POST /api/platform/approvals/[id]/approve or reject. */
import { requireCapabilityApi } from '@/server/api-auth';
import { can } from '@/server/permissions';
import { approvalChanges, loadApprovals } from '@/server/platform-approvals';
import { prisma } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('ops:write');
  if (gate instanceof Response) return gate;
  const rows = await loadApprovals(gate.user);
  const waiting = rows.filter((r) => r.status === 'PENDING' && r.resourceType === 'Restaurant' && r.resourceId);
  const now = waiting.length
    ? await prisma.restaurant.findMany({ where: { id: { in: waiting.map((r) => r.resourceId!) } }, select: { id: true, status: true, deletedAt: true, slug: true } })
    : [];
  return Response.json({
    reviewer: can(gate.user.role, 'approvals:review'),
    requests: rows.map((r) => ({ ...r, changes: r.status === 'PENDING' ? approvalChanges(r.action, now.find((n) => n.id === r.resourceId)) : [] }))
  }, { headers: { 'Cache-Control': 'no-store' } });
}
