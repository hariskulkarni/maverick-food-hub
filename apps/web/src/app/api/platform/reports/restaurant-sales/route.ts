import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { parseRange, deliverReport, reportRoute } from '@/server/reports/range';
import { buildSettlementReport } from '@/server/settlement';

export const GET = reportRoute(async (req: NextRequest) => {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { from, to, format } = parseRange(new URL(req.url));

  const restaurants = await prisma.restaurant.findMany({
    select: {
      id: true,
      name: true,
      branches: { select: { id: true } }
    }
  });

  const rows: unknown[][] = [];
  for (const r of restaurants) {
    const branchIds = r.branches.map((b) => b.id);
    if (branchIds.length === 0) {
      rows.push([r.id, r.name, 0, '0.00', '0.00', 0]);
      continue;
    }
    const [agg, refunds, settlement] = await Promise.all([
      prisma.order.aggregate({
        _sum: { total: true },
        _count: { _all: true },
        where: {
          branchId: { in: branchIds },
          placedAt: { gte: from, lte: to },
          status: { notIn: ['CANCELLED', 'PAYMENT_PENDING', 'PAYMENT_FAILED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN'] }
        }
      }),
      prisma.refund.count({
        where: {
          createdAt: { gte: from, lte: to },
          order: { branchId: { in: branchIds } }
        }
      }),
      buildSettlementReport(r.id, from, to)
    ]);
    const gmv = Number(agg._sum.total ?? 0);
    rows.push([r.id, r.name, agg._count._all, gmv.toFixed(2), settlement.summary.commission.toFixed(2), refunds]);
  }

  rows.sort((a, b) => Number(b[3]) - Number(a[3]));

  return deliverReport({
    format,
    headers: ['restaurantId', 'name', 'orders', 'gmv', 'commissionEarned', 'refundsCount'],
    rows,
    basename: 'restaurant-sales'
  });
});
