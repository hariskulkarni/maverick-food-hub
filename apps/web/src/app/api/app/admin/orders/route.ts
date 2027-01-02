import { branchControls } from '@/server/branch-status';
import { accessibleOrderScope, tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** GET /api/app/admin/orders : what stands around the orders board: its live channel, every branch on it, and the pauses. */
export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const scope = await accessibleOrderScope({ adminOnly: true });
  if (!scope) return Response.json({ error: 'No restaurant for this account.', reason: 'no_restaurant' }, { status: 404 });
  return Response.json({
    channel: scope.groupChannel,
    places: scope.branchIds.map((branchId) => ({ branchId, ...scope.labelByBranchId[branchId] })),
    branches: await branchControls(restaurant.id),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
