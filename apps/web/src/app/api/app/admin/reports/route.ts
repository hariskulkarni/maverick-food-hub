/** GET /api/app/admin/reports: the figures of /admin/reports for the staff app. The downloads are the website's own routes. */
import { loadDispatchStats, loadRestaurantReports } from '@/server/restaurant-reports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { restaurant, report, ids, figures } = await loadRestaurantReports();
    const { data, prep } = figures ? await loadDispatchStats(restaurant.id) : { data: null, prep: null };
    const s = data?.summary;
    return Response.json({
      restaurantName: restaurant.name,
      outlets: ids.length,
      /** Names of the group when the figures cover it. */
      group: report.rollup ? report.ctx.restaurants.map((r) => r.name) : null,
      /** Restaurants of a group whose sharing is off. */
      groupOff: report.rollupAvailableButOff ? report.ctx.restaurants.length : 0,
      figures,
      dispatch: data && s ? {
        readyTapRatePct: s.readyTapRatePct, prep: prep && prep.samples > 0 ? prep : null,
        foodWaitingMin: s.foodWaitingForRiderMin.p50, riderWaitMin: s.riderWaitAtRestaurantMin.p50, prepErrorMin: s.prepError.maeMin,
        onTimePct: s.onTimePct, orders: s.orders, unassignedNow: data.unassignedOver5MinLive,
      } : null,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (e instanceof Response) return e;
    throw e;
  }
}
