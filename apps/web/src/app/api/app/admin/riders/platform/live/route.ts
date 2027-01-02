/** GET /api/app/admin/riders/platform/live: what /platform/live loads with the page, for the staff app. Same shape as ../../live. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadZoneOutlines, platformBranchPins } from '@/server/live-fleet';
import { loadWaitingOrders } from '@/server/waiting-orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  const [branches, waitingOrders, zones] = await Promise.all([platformBranchPins(), loadWaitingOrders(), loadZoneOutlines()]);
  return Response.json({ now: Date.now(), branches, waitingOrders, zones }, { headers: { 'Cache-Control': 'no-store' } });
}
