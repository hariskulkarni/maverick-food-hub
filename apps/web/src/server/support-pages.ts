/** What the platform's support and feedback pages show. Used by the website and by the staff app. */
import { prisma } from '@/server/db';
import { summariseRatings, visibleForRole } from '@/server/feedback';
import { SUPPORT_TICKET_FIELDS } from '@/server/platform-rows';

export async function loadSupportTickets() {
  const [tickets, counts] = await Promise.all([
    prisma.supportTicket.findMany({
      select: SUPPORT_TICKET_FIELDS,
      orderBy: [{ status: 'asc' }, { priority: 'desc' }, { createdAt: 'desc' }],
      take: 500
    }),
    prisma.supportTicket.groupBy({ by: ['status'], _count: true })
  ]);
  const orders = await prisma.order.findMany({
    where: { id: { in: tickets.flatMap((t) => t.orderId ?? []) } },
    select: { id: true, code: true }
  });
  const codeOf = new Map(orders.map((o) => [o.id, o.code]));
  const of = (status: string) => counts.find((c) => c.status === status)?._count ?? 0;
  return {
    tickets: tickets.map((t) => ({ ...t, orderCode: codeOf.get(t.orderId ?? '') ?? null })),
    stats: { OPEN: of('OPEN'), IN_PROGRESS: of('IN_PROGRESS'), RESOLVED: of('RESOLVED'), CLOSED: of('CLOSED') }
  };
}

/** The last 30 days: totals, per restaurant, per rider, and the newest 200 without redaction. */
export async function loadPlatformFeedback() {
  const to = new Date();
  const from = new Date(to.getTime() - 30 * 86_400_000);

  const rows = await (prisma as any).orderFeedback.findMany({
    where: { createdAt: { gte: from, lt: to } },
    include: {
      order: {
        select: {
          code: true,
          total: true,
          branch: { select: { restaurantId: true, restaurant: { select: { name: true } } } },
          assignment: { select: { riderId: true, rider: { select: { user: { select: { name: true, phone: true } } } } } }
        }
      }
    },
    orderBy: { createdAt: 'desc' },
    take: 200
  });

  // Bucket for aggregates.
  const byRestaurantMap = new Map<string, { name: string; rows: any[] }>();
  const byRiderMap = new Map<string, { name: string; phone: string | null; rows: any[] }>();
  for (const r of rows) {
    const rid = r.order?.branch?.restaurantId;
    if (rid) {
      const name = r.order?.branch?.restaurant?.name ?? '(unknown)';
      if (!byRestaurantMap.has(rid)) byRestaurantMap.set(rid, { name, rows: [] });
      byRestaurantMap.get(rid)!.rows.push(r);
    }
    const ridId = r.order?.assignment?.riderId;
    if (ridId) {
      const u = r.order?.assignment?.rider?.user;
      if (!byRiderMap.has(ridId)) byRiderMap.set(ridId, { name: u?.name ?? '(unknown)', phone: u?.phone ?? null, rows: [] });
      byRiderMap.get(ridId)!.rows.push(r);
    }
  }
  return {
    overall: summariseRatings(rows),
    byRestaurant: [...byRestaurantMap.entries()].map(([id, b]) => ({ restaurantId: id, name: b.name, ...summariseRatings(b.rows) })),
    byRider: [...byRiderMap.entries()].map(([id, b]) => ({ riderId: id, name: b.name, phone: b.phone, ...summariseRatings(b.rows) })),
    // Full SUPER_ADMIN visibility.
    recent: rows.map((r: any) => ({
      ...visibleForRole(r, 'SUPER_ADMIN'),
      order: {
        id: r.orderId,
        code: r.order?.code ?? null,
        restaurant: r.order?.branch?.restaurant?.name ?? null,
        rider: r.order?.assignment?.rider?.user?.name ?? null
      }
    }))
  };
}
