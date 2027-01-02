import { restaurantSettings } from '@/server/restaurant-settings';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** GET /api/app/admin/settings : the restaurant's settings and its branches, as on /admin/settings and /admin/branches. */
export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return Response.json(await restaurantSettings(restaurant), { headers: { 'Cache-Control': 'no-store' } });
}
