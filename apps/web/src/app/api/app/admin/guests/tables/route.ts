/** GET /api/app/admin/guests/tables: the tables page (/admin/tables) for the staff app. */
import { loadTables } from '@/server/guest-pages';
import { tenantAdminOrError } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return Response.json(await loadTables(restaurant), { headers: { 'Cache-Control': 'no-store' } });
}
