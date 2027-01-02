/** Open alerts, rider SOS and the counts beside them: /platform/live-ops and the staff app. */
import type { Prisma } from '@prisma/client';
import { istStartOfDay } from '@/lib/ist';
import { ACTIVE_RIDER, ONLINE_RIDER } from '@/server/active-rider';
import { prisma } from '@/server/db';
import { SETTLED_ALERT } from '@/server/escalations';

export async function loadLiveOps() {
  const today = istStartOfDay();

  // An alert whose reason is gone closes at the next scan; do not show it until then.
  const openAlerts: Prisma.OrderEscalationWhereInput = { status: { in: ['OPEN', 'ACKNOWLEDGED'] }, NOT: { OR: SETTLED_ALERT } };

  const [
    escalations,
    severityCounts,
    resolvedToday,
    onlineRiders,
    totalRiders,
    pausedBranches,
    pendingPayment,
    codPendingAgg,
    activeSos
  ] = await Promise.all([
    prisma.orderEscalation.findMany({
      where: openAlerts,
      include: {
        order: {
          // This list goes to the browser: no delivery or pickup codes, no rider push token.
          select: {
            id: true, code: true, status: true,
            customer: { select: { id: true, name: true, phone: true } },
            branch: { select: { name: true, restaurant: { select: { id: true, name: true } } } },
            assignment: { select: { rider: { select: { id: true, user: { select: { name: true, phone: true, suspendedAt: true } } } } } }
          }
        }
      },
      orderBy: [{ severity: 'desc' }, { createdAt: 'asc' }],
      take: 200
    }),
    prisma.orderEscalation.groupBy({
      by: ['severity'],
      where: openAlerts,
      _count: true
    }),
    prisma.orderEscalation.count({
      where: { status: 'RESOLVED', resolvedAt: { gte: today } }
    }),
    prisma.riderProfile.count({ where: ONLINE_RIDER }),
    prisma.riderProfile.count({ where: ACTIVE_RIDER }),
    prisma.branch.count({ where: { isActive: false } }),
    prisma.order.count({ where: { isTest: false, status: 'PAYMENT_PENDING' } }),
    prisma.codCollection.aggregate({
      where: { status: { in: ['PENDING_COLLECTION', 'PARTIAL_COLLECTED', 'DEPOSIT_PENDING'] }, order: { isTest: false } },
      _sum: { amountToCollect: true },
      _count: true
    }),
    // Active rider SOS — the highest-priority signal; surfaced above the alert stack.
    prisma.sosAlert.findMany({
      where: { status: 'ACTIVE' },
      include: { rider: { select: { id: true, user: { select: { name: true, phone: true } } } } },
      orderBy: { triggeredAt: 'asc' },
      take: 50
    })
  ]);

  const sevMap: Record<string, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  for (const row of severityCounts) sevMap[row.severity] = row._count;

  const counts = {
    critical: sevMap.CRITICAL,
    high: sevMap.HIGH,
    medium: sevMap.MEDIUM,
    low: sevMap.LOW,
    resolvedToday,
    onlineRiders,
    totalRiders,
    pausedBranches,
    pendingPayment,
    codPendingCount: codPendingAgg._count,
    codPendingSum: Number(codPendingAgg._sum.amountToCollect ?? 0)
  };

  return { escalations, counts, activeSos };
}
