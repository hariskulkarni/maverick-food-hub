/** GET /api/app/admin/reports/platform/analytics: /platform/analytics for the staff app. */
import { requireSuperAdminApi } from '@/server/api-auth';
import { gmvSeries, paymentSplit, peakHours, platformKpis, riderLeaderboard, spendDistribution, topProducts, topRestaurants } from '@/server/platform-analytics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const [kpi, series, restaurants, products, peaks, mix, riders, spend] = await Promise.all([
    platformKpis(), gmvSeries(30), topRestaurants(10), topProducts(10), peakHours(), paymentSplit(), riderLeaderboard(10), spendDistribution(),
  ]);
  return Response.json({ kpi, series, restaurants, products, peaks, mix, riders, spend }, { headers: { 'Cache-Control': 'no-store' } });
}
