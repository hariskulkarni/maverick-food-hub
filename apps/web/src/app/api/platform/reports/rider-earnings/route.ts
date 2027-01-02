import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { parseRange, deliverReport, reportRoute } from '@/server/reports/range';

export const GET = reportRoute(async (req: NextRequest) => {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { from, to, format } = parseRange(new URL(req.url));

  const assignments = await prisma.riderAssignment.findMany({
    where: {
      order: { isTest: false },
      // Trips cancelled after pickup are paid too.
      OR: [{ status: 'DELIVERED', deliveredAt: { gte: from, lte: to } }, { cancelPaidAt: { gte: from, lte: to } }]
    },
    select: {
      riderId: true,
      baseEarningsAmt: true,
      bonusAmt: true,
      tipAmt: true,
      earningsAmt: true,
      rider: { select: { user: { select: { name: true, phone: true } } } }
    }
  });

  const agg = new Map<string, { name: string; trips: number; base: number; bonus: number; tip: number; total: number }>();
  for (const a of assignments) {
    const id = a.riderId;
    const row = agg.get(id) ?? {
      name: a.rider.user.name ?? a.rider.user.phone ?? id,
      trips: 0, base: 0, bonus: 0, tip: 0, total: 0
    };
    row.trips += 1;
    row.base += Number(a.baseEarningsAmt);
    row.bonus += Number(a.bonusAmt);
    row.tip += Number(a.tipAmt);
    // Tips on existing rows were never charged to a customer, so they are listed but not owed.
    row.total += Number(a.earningsAmt) - Number(a.tipAmt);
    agg.set(id, row);
  }

  const rows = Array.from(agg.entries())
    .sort(([, a], [, b]) => b.total - a.total)
    .map(([riderId, r]) => [riderId, r.name, r.trips, r.base.toFixed(2), r.bonus.toFixed(2), r.tip.toFixed(2), r.total.toFixed(2)]);

  return deliverReport({
    format,
    from,
    to,
    headers: ['riderId', 'name', 'trips', 'base', 'bonus', 'tipsNotCharged', 'total'],
    rows,
    basename: 'rider-earnings'
  });
});
