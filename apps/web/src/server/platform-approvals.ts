/** The approval queue: /platform/approvals and the staff app. */
import { prisma } from '@/server/db';
import { can } from '@/server/permissions';

/** Who may decide sees every request; who may only ask sees their own. */
export async function loadApprovals(user: { id: string; role: string }) {
  const reviewer = can(user.role, 'approvals:review');
  const requests = await prisma.approvalRequest.findMany({
    where: reviewer ? {} : { requestedById: user.id },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 200,
    include: {
      requestedBy: { select: { name: true, email: true } },
      reviewedBy: { select: { name: true, email: true } },
    },
  });

  return requests.map((r) => ({
    id: r.id,
    action: r.action,
    capability: r.capability,
    status: r.status as string,
    summary: r.summary,
    resourceType: r.resourceType,
    resourceId: r.resourceId,
    requestedBy: r.requestedBy?.name ?? r.requestedBy?.email ?? 'Unknown',
    reviewedBy: r.reviewedBy?.name ?? r.reviewedBy?.email ?? null,
    reviewNote: r.reviewNote,
    executionError: r.executionError,
    createdAt: r.createdAt.toISOString(),
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
  }));
}

export interface ApprovalChange { label: string; from: string; to: string }

/** What approving changes, in words, from the state the restaurant is in now. Follows the executors in server/approvals.ts. */
export function approvalChanges(action: string, now?: { status: string; deletedAt: Date | null; slug: string }): ApprovalChange[] {
  if (!now || now.deletedAt) return [];
  const status = now.status.charAt(0) + now.status.slice(1).toLowerCase();
  const orders = { label: 'Customers can order', from: now.status === 'ACTIVE' ? 'Yes' : 'No', to: 'No' };
  if (action === 'restaurant.suspend') return [{ label: 'Restaurant', from: status, to: 'Suspended' }, orders];
  if (action === 'restaurant.archive') return [{ label: 'Restaurant', from: status, to: 'Archived' }, orders, { label: 'Web address', from: `/r/${now.slug}`, to: 'Free for another restaurant' }];
  return [];
}
