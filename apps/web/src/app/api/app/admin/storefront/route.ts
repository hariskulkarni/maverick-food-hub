import { storefrontForApp } from '@/server/storefront-page';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** GET /api/app/admin/storefront : the design, categories and kitchen settings, as on /admin/storefront and /admin/storefront/kitchen. */
export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return Response.json(await storefrontForApp(restaurant), { headers: { 'Cache-Control': 'no-store' } });
}
