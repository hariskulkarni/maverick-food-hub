/** What a restaurant's Reports page shows, for the website and the staff app. */
import { prisma } from './db';
import { bestSellers, customerInsights, leastSellers, riderPerformance, salesSeries } from './analytics';
import { STAFF_BRANCH_ORDER } from './branch-pause';
import { getDispatchInsights, istToday } from './dispatch/insights';
import { getJitConfig } from './dispatch/settings';
import { log } from './log';
import { requireAdminReportScope } from './reports/admin-branch';
import { childBreakdownRange, groupSalesSeries } from '@/app/admin/reports/_group-metrics';

/** Throws a 401/403/404 Response unless the caller ADMINs the active restaurant. `figures` is null while it has no branch. */
export async function loadRestaurantReports() {
  const { restaurant, report, branchIds: ids } = await requireAdminReportScope();
  const branch = await prisma.branch.findFirst({ where: { restaurantId: restaurant.id }, orderBy: STAFF_BRANCH_ORDER });
  if (!branch) return { restaurant, report, ids, figures: null };
  const [sales, best, least, riders, customers, breakdown] = await Promise.all([
    report.rollup ? groupSalesSeries(ids, 30) : salesSeries(ids, 30),
    bestSellers(ids, 10), leastSellers(ids, 5), riderPerformance(ids), customerInsights(ids),
    report.rollup ? childBreakdownRange(report.ctx, 30) : Promise.resolve([]),
  ]);
  return { restaurant, report, ids, figures: { sales, best, least, riders, customers, breakdown } };
}

/** Kitchen and dispatch, last 30 IST days. `data` is null when the figures are unavailable. */
export async function loadDispatchStats(restaurantId: string) {
  const to = istToday();
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  let data: Awaited<ReturnType<typeof getDispatchInsights>> | null = null;
  try {
    const cfg = await getJitConfig();
    data = await getDispatchInsights({ from, to, restaurantId }, { slaMin: cfg.promiseSlaMin, includeRestaurants: false, includeZones: false });
  } catch (e) {
    log.error({ err: (e as Error).message, restaurantId }, 'dispatch card failed');
  }
  const prep = await prisma.restaurantPrepStat.findUnique({
    where: { restaurantId_hourBucket: { restaurantId, hourBucket: -1 } },
    select: { samples: true, p50Min: true, p90Min: true },
  }).catch(() => null);
  return { data, prep };
}
