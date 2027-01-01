/**
 * Resolve the admin's branch the same way every admin/* endpoint does:
 * pick the restaurant's primary branch (active first, then oldest; a paused
 * branch still counts) of the requireRestaurant() result.
 */

import { prisma } from '../db';
import { accessibleOrderScope, requireRestaurant, requireTenantAdmin } from '../tenancy';
import { resolveGroupReport } from '../group-scope';
import { STAFF_BRANCH_ORDER } from '@/server/branch-pause';

export async function requireAdminBranch() {
  const restaurant = await requireRestaurant();
  const branch = await prisma.branch.findFirstOrThrow({
    where: { restaurantId: restaurant.id },
    orderBy: STAFF_BRANCH_ORDER
  });
  return { restaurant, branch };
}

/**
 * What the Reports page shows AND what every download contains, so the two cannot
 * differ: all outlets of the active restaurant, or of its group when it is the
 * parent and group report sharing is on.
 * Throws a 401/403/404 Response unless the caller ADMINs the active restaurant.
 */
export async function requireAdminReportScope() {
  // Reports + exports carry revenue and customer PII → tenant ADMIN only (P1-4).
  const restaurant = await requireTenantAdmin();
  const report = await resolveGroupReport(restaurant.id);
  if (!report.rollup) return { restaurant, report, branchIds: report.branchIds, owner: restaurant.name };
  // A parent ADMIN who holds only a KITCHEN grant on a child is not its admin: leave that child out.
  const admin = await accessibleOrderScope({ adminOnly: true });
  const restaurants = report.ctx.restaurants.filter((r) => admin?.restaurantIds.includes(r.id));
  const branchIds = report.branchIds.filter((id) => admin?.branchIds.includes(id));
  const ctx = { ...report.ctx, restaurants, restaurantIds: restaurants.map((r) => r.id), branchIds };
  /** Whose numbers a download holds. */
  const owner = restaurants.length > 1 ? restaurants.map((r) => r.name).join(', ') : restaurant.name;
  return { restaurant, report: { ...report, ctx, branchIds }, branchIds, owner };
}
