/** GET: the numbers of /platform for the staff app, cut to what the role may see. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadPlatformDashboard } from '@/server/platform-dashboard';

export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('platform:view');
  if (gate instanceof Response) return gate;
  const { latestOrders, ...d } = await loadPlatformDashboard(gate.user.role);
  return Response.json({
    ...d,
    latestOrders: latestOrders.map((o) => ({
      id: o.id, code: o.code, status: o.status, total: o.total, placedAt: o.placedAt, paymentMethod: o.paymentMethod, fulfillmentType: o.fulfillmentType,
      restaurant: o.branch.restaurant.name, customer: o.customer.name ?? o.customer.phone
    }))
  }, { headers: { 'Cache-Control': 'no-store' } });
}
