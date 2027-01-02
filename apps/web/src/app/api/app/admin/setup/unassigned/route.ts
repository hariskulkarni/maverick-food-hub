/** GET: the restaurants without a brand, as the picker of /platform/brands/[id] shows them. */
import { requireSuperAdminApi } from '@/server/api-auth';
import { unassignedRestaurants } from '@/server/content-pickers';

export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  return Response.json({ restaurants: await unassignedRestaurants() }, { headers: { 'Cache-Control': 'no-store' } });
}
