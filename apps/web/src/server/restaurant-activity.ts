import { prisma } from './db';

export interface ActivityRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: any;
  after: any;
  createdAt: string;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
}

/** The 50 most recent menu and integration changes of one restaurant, with who made them. */
export async function loadRestaurantActivity(restaurantId: string): Promise<ActivityRow[]> {
  const rows = await prisma.auditLog.findMany({
    where: {
      restaurantId,
      OR: [
        { action: { startsWith: 'menu.' } },
        { action: { startsWith: 'integration.' } }
      ]
    },
    orderBy: { createdAt: 'desc' },
    take: 50
  });

  const actorIds = Array.from(new Set(rows.map((r) => r.actorId).filter(Boolean) as string[]));
  const users = actorIds.length > 0
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true, email: true }
      })
    : [];
  const byId = new Map(users.map((u) => [u.id, u]));

  return rows.map((r) => {
    const u = r.actorId ? byId.get(r.actorId) : null;
    return {
      id: r.id,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
      createdAt: r.createdAt.toISOString(),
      actorName: u?.name ?? null,
      actorEmail: u?.email ?? null,
      actorRole: r.actorRole ?? null
    };
  });
}
