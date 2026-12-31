import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { KEEP_SNAPSHOTS, snapshotCutoff } from '@/server/menu-history';
import { withBranch } from '../import/_helpers';

/** GET /api/admin/menu/history?branchId=… : the bulk changes that can still be undone, newest first. */
export async function GET(req: NextRequest) {
  return withBranch(req.nextUrl.searchParams.get('branchId'), async ({ branchId }) => {
    const rows = await prisma.menuSnapshot.findMany({
      where: { branchId, createdAt: { gte: snapshotCutoff() } }, orderBy: { createdAt: 'desc' }, take: KEEP_SNAPSHOTS,
      select: { id: true, summary: true, actorId: true, createdAt: true },
    });
    const people = await prisma.user.findMany({ where: { id: { in: rows.flatMap((r) => r.actorId ?? []) } }, select: { id: true, name: true, email: true } });
    const nameOf = new Map(people.map((p) => [p.id, p.name || p.email]));
    return Response.json({ changes: rows.map(({ actorId, ...r }) => ({ ...r, who: (actorId && nameOf.get(actorId)) || null })) });
  });
}
