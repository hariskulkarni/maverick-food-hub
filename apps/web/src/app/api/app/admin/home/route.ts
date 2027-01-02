import type { NextRequest } from 'next/server';
import { branchesWithoutDelivery, dashboardNumbers, lateOrders } from '@/server/admin-dashboard';
import { branchControls } from '@/server/branch-status';
import { resolveGroupReport } from '@/server/group-scope';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** GET /api/app/admin/home?branchId= : the figures of the website's dashboard, and which branches take orders now. */
export async function GET(req: NextRequest) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const [report, branches] = await Promise.all([resolveGroupReport(restaurant.id), branchControls(restaurant.id)]);
  const branchId = req.nextUrl.searchParams.get('branchId') || undefined;
  if (branchId && !branches.some((b) => b.id === branchId)) return Response.json({ error: 'Branch not found.', reason: 'not_found' }, { status: 404 });
  const [{ kpi, sales, ci, breakdown }, late, noDelivery] = await Promise.all([
    dashboardNumbers(report, branchId),
    lateOrders(branchId ? [branchId] : report.branchIds),
    branchesWithoutDelivery(restaurant.id),
  ]);
  return Response.json({
    restaurantName: restaurant.name,
    branches,
    kpi: { ...kpi, late, avgOrderValue: ci.avgOrderValue },
    sales,
    breakdown,
    noDelivery,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
