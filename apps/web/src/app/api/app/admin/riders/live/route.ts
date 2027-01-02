/**
 * GET /api/app/admin/riders/live: what /admin/live loads with the page, for the staff app. Branch pins, delivery
 * zones and orders without a rider; the riders themselves come from the poll (/api/admin/live/riders). `now` lets the phone tell how
 * old a position is when its own clock is wrong.
 */
import { adminBranchPins, adminFleetBranches, loadZoneOutlines } from '@/server/live-fleet';
import { tenantAdminOrError } from '@/server/tenancy';
import { loadWaitingOrders } from '@/server/waiting-orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const group = await adminFleetBranches(restaurant.id);
  const branchIds = group.branches.map((b) => b.id);
  const [waitingOrders, zones] = await Promise.all([loadWaitingOrders(branchIds), loadZoneOutlines(branchIds)]);
  return Response.json({ now: Date.now(), branches: adminBranchPins(group), waitingOrders, zones }, { headers: { 'Cache-Control': 'no-store' } });
}
