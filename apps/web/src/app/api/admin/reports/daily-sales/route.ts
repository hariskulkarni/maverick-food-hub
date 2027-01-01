import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { istDayKey } from '@/lib/ist';
import { ORDER_VALUE, orderValue, REVENUE_STATUS_FILTER } from '@/server/reports/revenue';
import { orderRefunds, SETTLEMENT_ORDER_SELECT } from '@/server/settlement';
import { requireAdminReportScope } from '@/server/reports/admin-branch';
import { parseRange, deliverReport, reportRoute } from '@/server/reports/range';

export const dynamic = 'force-dynamic';

export const GET = reportRoute(async (req: NextRequest) => {
  const { branchIds, owner } = await requireAdminReportScope();
  const { from, to, format } = parseRange(new URL(req.url));

  const orders = await prisma.order.findMany({
    where: {
      branchId: { in: branchIds },
      placedAt: { gte: from, lte: to },
      status: REVENUE_STATUS_FILTER
    },
    select: { placedAt: true, ...ORDER_VALUE, refunds: SETTLEMENT_ORDER_SELECT.refunds }
  });

  // Net sales + tax + delivery + packing = gross sales; gross sales - refunds = the last column.
  const buckets = new Map<string, number[]>();
  for (const o of orders) {
    const day = istDayKey(o.placedAt);
    const gross = orderValue(o);
    const refunded = Math.min(gross, orderRefunds(o.refunds).reduce((s, r) => s + Number(r.amount), 0));
    const [food, discount] = [Number(o.subtotal), Number(o.discountAmount)];
    const amounts = [food, discount, food - discount, Number(o.taxAmount), Number(o.deliveryFee), Number(o.packagingFee), gross, refunded, gross - refunded];
    const b = buckets.get(day) ?? [0, ...amounts.map(() => 0)];
    b[0]! += 1;
    amounts.forEach((a, i) => { b[i + 1]! += a; });
    buckets.set(day, b);
  }

  const rows = Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, [count, ...amounts]]) => [day, count, ...amounts.map((a) => a.toFixed(2))]);

  return deliverReport({
    format,
    from,
    to,
    owner,
    headers: ['Date', 'Orders', 'Food', 'Discounts', 'Net sales', 'Tax', 'Delivery fees', 'Packing', 'Gross sales', 'Refunds', 'Sales after refunds'],
    rows,
    basename: 'daily-sales'
  });
});
