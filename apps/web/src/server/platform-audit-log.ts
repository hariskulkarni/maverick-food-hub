/** The rows of /platform/audit-log, for the page and the staff app. */
import { isDayKey, istDayKey, istStartOfDay, istEndOfDay } from '@/lib/ist';
import { prisma } from '@/server/db';

export interface AuditFilters { actorId?: string; action?: string; entityType?: string; from?: string; to?: string; q?: string }

/** The start or end of a typed day; undefined for a day that does not exist. */
function edge(v: string | undefined, of: (day: string) => Date): Date | undefined {
  return v && isDayKey(v) && istDayKey(of(v)) === v ? of(v) : undefined;
}

export async function loadAuditLog(sp: AuditFilters, take: number) {
  const where: any = {};
  if (sp.actorId) where.actorId = sp.actorId;
  if (sp.action) where.action = sp.action;
  if (sp.entityType) where.entityType = sp.entityType;
  if (sp.from || sp.to) {
    where.createdAt = {};
    where.createdAt.gte = edge(sp.from, istStartOfDay);
    where.createdAt.lte = edge(sp.to, istEndOfDay);
  }
  if (sp.q?.trim()) {
    const q = sp.q.trim();
    where.OR = [
      { entityId: { contains: q, mode: 'insensitive' } },
      { action: { contains: q, mode: 'insensitive' } },
      { ipAddress: { contains: q } },
      { actorId: q }
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take }),
    prisma.auditLog.count({ where })
  ]);

  const actorIds = Array.from(new Set(rows.map((r) => r.actorId).filter(Boolean) as string[]));
  const actors = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true, email: true, phone: true, role: true }
      })
    : [];
  const actorMap = Object.fromEntries(actors.map((a) => [a.id, a]));

  const [actions, entityTypes] = await Promise.all([
    prisma.auditLog.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' }, take: 200 }),
    prisma.auditLog.findMany({ distinct: ['entityType'], select: { entityType: true }, orderBy: { entityType: 'asc' }, take: 200 })
  ]);

  return {
    rows: rows.map((r) => ({ ...r, actor: r.actorId ? actorMap[r.actorId] ?? null : null })),
    total,
    facets: { actions: actions.map((a) => a.action), entityTypes: entityTypes.map((e) => e.entityType) }
  };
}
