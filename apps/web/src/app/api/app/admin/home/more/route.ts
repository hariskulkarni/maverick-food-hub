import type { NextRequest } from 'next/server';
import { activityText } from '@/lib/activity-text';
import { setupChecklist } from '@/lib/onboarding/checklist';
import { dashboardDetails, dashboardSetup } from '@/server/admin-dashboard';
import { branchControls } from '@/server/branch-status';
import { resolveGroupReport } from '@/server/group-scope';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** GET /api/app/admin/home/more?branchId= : the lower half of the website's dashboard, apart so that the day's figures never wait for it. */
export async function GET(req: NextRequest) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const branchId = req.nextUrl.searchParams.get('branchId') || undefined;
  if (branchId && !(await branchControls(restaurant.id)).some((b) => b.id === branchId)) return Response.json({ error: 'Branch not found.', reason: 'not_found' }, { status: 404 });
  const report = await resolveGroupReport(restaurant.id);
  const [{ sellers, peak, mix, recentActivity }, { onboarding, showChecklist }] = await Promise.all([
    dashboardDetails(report, restaurant.id, branchId),
    dashboardSetup(restaurant.id),
  ]);
  return Response.json({
    sellers, peak, mix,
    changes: recentActivity.map((a) => ({ id: a.id, text: activityText(a, 'Your team'), at: a.createdAt })),
    setup: showChecklist ? setupChecklist(onboarding) : null,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
