import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { parseRange, deliverReport, reportRoute } from '@/server/reports/range';
import { SETTLEMENT_ORDER_SELECT, settlementLineOf } from '@/server/settlement';
import { istDayKey } from '@/lib/ist';

export const GET = reportRoute(async (req: NextRequest) => {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { from, to, format } = parseRange(new URL(req.url));

  const orders = await prisma.order.findMany({
    where: { placedAt: { gte: from, lte: to } },
    select: {
      ...SETTLEMENT_ORDER_SELECT,
      total: true,
      branch: { select: { restaurant: { select: { commissionPct: true, paymentFeePct: true } } } },
      assignment: { select: { earningsAmt: true, tipAmt: true } }
    }
  });

  const ignored = new Set(['CANCELLED', 'PAYMENT_PENDING', 'PAYMENT_FAILED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN']);
  const buckets = new Map<string, { orders: number; gmv: number; commission: number; deliveryFees: number; riderPayouts: number }>();
  for (const o of orders) {
    if (ignored.has(o.status)) continue;
    const day = istDayKey(o.placedAt);
    const b = buckets.get(day) ?? { orders: 0, gmv: 0, commission: 0, deliveryFees: 0, riderPayouts: 0 };
    const gmv = Number(o.total);
    b.orders += 1;
    b.gmv += gmv;
    b.commission += settlementLineOf(o, o.branch.restaurant).commission;
    b.deliveryFees += Number(o.deliveryFee);
    b.riderPayouts += Number(o.assignment?.earningsAmt ?? 0) - Number(o.assignment?.tipAmt ?? 0); // tips were never charged
    buckets.set(day, b);
  }

  const rows = Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, b]) => [day, b.orders, b.gmv.toFixed(2), b.commission.toFixed(2), b.deliveryFees.toFixed(2), b.riderPayouts.toFixed(2)]);

  return deliverReport({
    format,
    headers: ['date', 'orders', 'gmv', 'commission', 'deliveryFees', 'riderPayouts'],
    rows,
    basename: 'gmv-by-day'
  });
});
