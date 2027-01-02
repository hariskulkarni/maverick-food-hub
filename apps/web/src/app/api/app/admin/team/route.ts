import { PUBLIC_SITE, restaurantTeam } from '@/server/restaurant-settings';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** GET /api/app/admin/team : who can sign in to the restaurant, as on /admin/team. */
export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return Response.json({ name: restaurant.name, signInUrl: `${PUBLIC_SITE()}/r/${restaurant.slug}/staff`, ...(await restaurantTeam(restaurant)) }, { headers: { 'Cache-Control': 'no-store' } });
}
