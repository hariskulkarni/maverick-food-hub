/** GET: the challenges that count orders of this restaurant (/admin/challenges, read only) for the staff app. */
import { loadChallenges, loadPlatformChallenges } from '@/app/admin/challenges/load-challenges';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const [own, platform] = await Promise.all([loadChallenges({ restaurantId: restaurant.id }), loadPlatformChallenges(restaurant.brandId)]);
  return Response.json({ challenges: [...own.challenges, ...platform], rewardsThisMonth: own.rewardsThisMonth }, { headers: { 'Cache-Control': 'no-store' } });
}
