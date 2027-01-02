/** GET /api/app/admin/riders/roster: the riders page of a restaurant (/admin/riders) for the staff app. */
import { loadDedicatedRoster } from '@/server/dedicated-roster';
import { tenantAdminOrError } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return Response.json(await loadDedicatedRoster(restaurant), { headers: { 'Cache-Control': 'no-store' } });
}
