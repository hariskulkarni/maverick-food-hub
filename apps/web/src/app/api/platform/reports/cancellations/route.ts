import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { parseRange, deliverReport, reportRoute } from '@/server/reports/range';
import { CANCELLED_STATUSES } from '@/server/reports/revenue';


export const GET = reportRoute(async (req: NextRequest) => {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { from, to, format } = parseRange(new URL(req.url));

  const orders = await prisma.order.findMany({
    where: {
      isTest: false,
      // A refund moves the order on to REFUND_*, so the cancellation stamp counts; old rows without it go by status.
      OR: [
        { cancelledAt: { gte: from, lte: to } },
        { cancelledAt: null, status: { in: CANCELLED_STATUSES }, placedAt: { gte: from, lte: to } }
      ]
    },
    select: {
      code: true,
      status: true,
      cancelledBy: true,
      cancelReason: true,
      cancellationReason: true,
      customer: { select: { name: true, phone: true } },
      branch: { select: { restaurant: { select: { name: true } } } },
      refunds: { where: { status: { not: 'FAILED' } }, select: { amount: true } }
    },
    orderBy: { cancelledAt: 'desc' }
  });

  const rows = orders.map((o) => {
    const refunded = o.refunds.reduce((s, r) => s + Number(r.amount), 0);
    const reason = o.cancellationReason ?? o.cancelReason ?? '';
    return [
      o.code,
      o.branch.restaurant.name,
      o.customer.name ?? o.customer.phone ?? '',
      o.status,
      reason,
      refunded.toFixed(2)
    ];
  });

  return deliverReport({
    format,
    from,
    to,
    headers: ['code', 'restaurant', 'customer', 'cancelledBy', 'reason', 'refundedAmount'],
    rows,
    basename: 'cancellations'
  });
});
