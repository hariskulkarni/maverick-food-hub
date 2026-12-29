/**
 * GET /api/platform/audit-log
 *
 * Super-admin only. Returns paginated AuditLog rows joined with the actor's
 * minimal identity. Supported filters:
 *
 *   ?actorId=…        single actor
 *   ?action=…         exact action string (e.g. "restaurant.approve")
 *   ?entityType=…     e.g. "Order", "Coupon", "Restaurant"
 *   ?from=ISO         createdAt >= from
 *   ?to=ISO           createdAt <= to
 *   ?q=…              free-text — matches entityId, ipAddress, action, OR
 *                     actor.email / actor.name / actor.phone (insensitive)
 *   ?limit=200        cap rows (default 200, max 1000)
 */
import { NextRequest } from 'next/server';
import { isDayKey, istEndOfDay, istStartOfDay } from '@/lib/ist';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  // Non-throwing gate: a thrown Response from a route handler becomes a 500.
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const url = new URL(req.url);
  const actorId = url.searchParams.get('actorId') || undefined;
  const action = url.searchParams.get('action') || undefined;
  const entityType = url.searchParams.get('entityType') || undefined;
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const q = url.searchParams.get('q')?.trim() || '';
  const limit = Math.max(1, Math.min(Number(url.searchParams.get('limit')) || 200, 1000));

  const where: Prisma.AuditLogWhereInput = {};
  if (actorId) where.actorId = actorId;
  if (action) where.action = action;
  if (entityType) where.entityType = entityType;
  const fromDate = from ? new Date(from) : null;
  const toDate = to ? new Date(to) : null;
  if ((fromDate && isNaN(fromDate.getTime())) || (toDate && isNaN(toDate.getTime()))) {
    return Response.json({ error: 'from / to must be valid ISO dates.' }, { status: 400 });
  }
  if (fromDate || toDate) {
    // A plain day means that whole day in India.
    where.createdAt = {};
    if (fromDate) (where.createdAt as any).gte = isDayKey(from!) ? istStartOfDay(from!) : fromDate;
    if (toDate)   (where.createdAt as any).lte = isDayKey(to!) ? istEndOfDay(to!) : toDate;
  }
  if (q) {
    // AuditLog has no actor relation, so resolve matching actors first.
    const matchingActors = await prisma.user.findMany({
      where: {
        OR: [
          { email: { contains: q, mode: 'insensitive' } },
          { name: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q } },
        ],
      },
      select: { id: true },
      take: 200,
    });
    where.OR = [
      { entityId: { contains: q, mode: 'insensitive' } },
      { action: { contains: q, mode: 'insensitive' } },
      { ipAddress: { contains: q } },
      { actorId: q },
      ...(matchingActors.length ? [{ actorId: { in: matchingActors.map((u) => u.id) } }] : []),
    ];
  }

  const rows = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: limit
  });

  // Look up actor identities in one round-trip
  const actorIds = Array.from(new Set(rows.map((r) => r.actorId).filter(Boolean) as string[]));
  const actors = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true, email: true, phone: true, role: true }
      })
    : [];
  const actorMap = new Map(actors.map((a) => [a.id, a]));

  // Aggregate distinct actions + entityTypes for filter chips on the client
  const [actions, entityTypes] = await Promise.all([
    prisma.auditLog.findMany({
      distinct: ['action'],
      select: { action: true },
      orderBy: { action: 'asc' },
      take: 200
    }),
    prisma.auditLog.findMany({
      distinct: ['entityType'],
      select: { entityType: true },
      orderBy: { entityType: 'asc' },
      take: 200
    })
  ]);

  return Response.json({
    rows: rows.map((r) => ({
      ...r,
      actor: r.actorId ? actorMap.get(r.actorId) ?? null : null
    })),
    facets: {
      actions: actions.map((a) => a.action),
      entityTypes: entityTypes.map((e) => e.entityType)
    },
    total: rows.length
  });
}
