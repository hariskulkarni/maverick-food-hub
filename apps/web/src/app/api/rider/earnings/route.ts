/**
 * GET /api/rider/earnings
 *
 * JSON earnings summary for the native app's Earnings tab — lifetime totals
 * from RiderProfile plus today's tally and the most recent delivered runs.
 * (The CSV/XLSX statement lives at /api/rider/reports/statement; this is the
 * lightweight in-app view.)
 *
 * Tips on old orders were recorded but never charged to anyone, so they are not
 * earnings and are left out. `tip` and `totalTips` stay as 0 for older app builds.
 */
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { getRiderEarningsGoals } from '@/server/platform-settings';
import { riderExtraCredits } from '@/server/rider-payments';
import { tripLabel } from '@/server/rider-trip-pay';
import { istDayKey, istStartOfDay, istStartOfWeek } from '@/lib/ist';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const earned = (a: { earningsAmt: unknown; tipAmt: unknown }) => Math.round((Number(a.earningsAmt ?? 0) - Number(a.tipAmt ?? 0)) * 100) / 100;

export async function GET() {
  const session = await auth({ paused: true });
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: {
      id: true,
      totalEarnings: true,
      totalDeliveries: true,
      rating: true,
    },
  });
  if (!profile) return new Response('No rider profile', { status: 404 });

  const recent = await prisma.riderAssignment.findMany({
    where: { riderId: profile.id, OR: [{ status: 'DELIVERED' }, { cancelPaidAt: { not: null } }] },
    orderBy: { assignedAt: 'desc' },
    take: 20,
    select: {
      id: true,
      deliveredAt: true,
      cancelPaidAt: true,
      failedTripPay: true,
      earningsAmt: true,
      baseEarningsAmt: true,
      tipAmt: true,
      order: { select: { code: true } },
    },
  });

  // P2-17 / P1-16: today / this week are IST periods computed with aggregate
  // queries (not from the last 20 rows), and goals come from platform config.
  const now = new Date();
  const todayStart = istStartOfDay(now);
  const weekStart = istStartOfWeek(now);
  const sevenDaysStart = new Date(todayStart.getTime() - 6 * 24 * 60 * 60 * 1000);
  // A test delivery stays in the recent list (TEST- code, ₹0) but counts nowhere.
  const delivered = { riderId: profile.id, status: 'DELIVERED' as const, order: { isTest: false } };
  const [todayAgg, weekAgg, lastSeven, goals, cancelled] = await Promise.all([
    prisma.riderAssignment.aggregate({ where: { ...delivered, deliveredAt: { gte: todayStart } }, _sum: { earningsAmt: true, tipAmt: true }, _count: { _all: true } }),
    prisma.riderAssignment.aggregate({ where: { ...delivered, deliveredAt: { gte: weekStart } }, _sum: { earningsAmt: true, tipAmt: true }, _count: { _all: true } }),
    prisma.riderAssignment.findMany({ where: { ...delivered, deliveredAt: { gte: sevenDaysStart } }, select: { deliveredAt: true, earningsAmt: true, tipAmt: true } }),
    getRiderEarningsGoals(),
    // Trips cancelled or failed after pickup: paid, but not a delivery.
    prisma.riderAssignment.findMany({ where: { riderId: profile.id, cancelPaidAt: { gte: new Date(Math.min(+weekStart, +sevenDaysStart)) } }, select: { cancelPaidAt: true, earningsAmt: true, tipAmt: true } }),
  ]);
  const paidAt = (r: (typeof recent)[number]) => (r.deliveredAt ?? r.cancelPaidAt)!;
  const periodStart = Math.min(+weekStart, +sevenDaysStart);
  // The list shows the last 20 entries, so a bonus older than a full list of trips is not needed.
  const listStart = recent.length < 20 ? 0 : Math.min(...recent.map((r) => +paidAt(r)));
  const extras = await riderExtraCredits(profile.id, new Date(Math.min(periodStart, listStart)));
  // Paid, but not a delivery.
  const other = [...cancelled.map((c) => ({ at: c.cancelPaidAt!, amount: earned(c) })), ...extras];
  const withOther = (sum: { earningsAmt: unknown; tipAmt: unknown }, since: Date) =>
    Math.round((earned(sum) + other.reduce((s, c) => (c.at >= since ? s + c.amount : s), 0)) * 100) / 100;
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(sevenDaysStart.getTime() + i * 24 * 60 * 60 * 1000);
    return { date: istDayKey(d), earnings: 0, deliveries: 0 };
  });
  for (const r of lastSeven) {
    if (!r.deliveredAt) continue;
    const day = days.find((x) => x.date === istDayKey(r.deliveredAt!));
    if (day) {
      day.earnings = Math.round((day.earnings + earned(r)) * 100) / 100;
      day.deliveries += 1;
    }
  }
  for (const c of other) {
    const day = days.find((x) => x.date === istDayKey(c.at));
    if (day) day.earnings = Math.round((day.earnings + c.amount) * 100) / 100;
  }

  return Response.json({
    lifetime: {
      totalEarnings: Number(profile.totalEarnings),
      totalTips: 0,
      totalDeliveries: profile.totalDeliveries,
      rating: profile.rating,
    },
    today: { earnings: withOther(todayAgg._sum, todayStart), deliveries: todayAgg._count._all },
    week: { earnings: withOther(weekAgg._sum, weekStart), deliveries: weekAgg._count._all },
    goals,
    last7Days: days,
    recent: [
      ...recent.map((r) => ({
        id: r.id,
        orderCode: tripLabel(r),
        deliveredAt: paidAt(r)?.toISOString() ?? null,
        earnings: earned(r),
        base: Number(r.baseEarningsAmt),
        tip: 0,
      })),
      // `orderCode` is the line's title in the app; `extra` says it is not an order.
      ...extras.map((x) => ({ id: x.id, orderCode: x.label, deliveredAt: x.at.toISOString(), earnings: x.amount, base: 0, tip: 0, extra: true })),
    ]
      .sort((a, b) => (b.deliveredAt ?? '').localeCompare(a.deliveredAt ?? ''))
      .slice(0, 20),
  });
}
