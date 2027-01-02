import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { parseRange, deliverReport, reportRoute } from '@/server/reports/range';
import { formatIst } from '@/lib/ist';

// SLA target end-to-end in minutes, from placing the order, or from the time the customer chose for a later order.
// 45 min is the platform-wide default; can be made per-restaurant later.
const SLA_MIN = 45;

export const GET = reportRoute(async (req: NextRequest) => {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { from, to, format } = parseRange(new URL(req.url));

  const orders = await prisma.order.findMany({
    where: {
      isTest: false,
      status: 'DELIVERED',
      placedAt: { gte: from, lte: to },
      deliveredAt: { not: null }
    },
    select: {
      code: true,
      placedAt: true,
      scheduledFor: true,
      deliveredAt: true,
      branch: { select: { restaurant: { select: { name: true } } } }
    }
  });

  const rows: unknown[][] = [];
  for (const o of orders) {
    if (!o.deliveredAt) continue;
    const actualMin = Math.round((o.deliveredAt.getTime() - (o.scheduledFor ?? o.placedAt).getTime()) / 60000);
    if (actualMin <= SLA_MIN) continue;
    rows.push([
      o.code,
      o.branch.restaurant.name,
      formatIst(o.placedAt),
      formatIst(o.deliveredAt),
      SLA_MIN,
      actualMin
    ]);
  }

  rows.sort((a, b) => Number(b[5]) - Number(a[5]));

  return deliverReport({
    format,
    from,
    to,
    headers: ['code', 'restaurant', 'placedAtIst', 'deliveredAtIst', 'slaMin', 'actualMin'],
    rows,
    basename: 'delayed-orders'
  });
});
