/** GET /api/app/admin/guests/review-kit: the printable review QR (/admin/reviews/kit) for the staff app. */
import { loadReviewKit } from '@/server/guest-pages';
import { tenantAdminOrError } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return Response.json(await loadReviewKit(restaurant), { headers: { 'Cache-Control': 'no-store' } });
}
