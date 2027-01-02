/** GET: the coupon campaigns of a restaurant (/admin/coupon-campaigns) for the staff app. */
import { loadCampaigns } from '@/server/coupon-campaigns';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return Response.json(await loadCampaigns(restaurant.id), { headers: { 'Cache-Control': 'no-store' } });
}
