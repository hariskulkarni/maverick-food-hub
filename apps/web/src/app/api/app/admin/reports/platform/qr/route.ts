/** GET /api/app/admin/reports/platform/qr: the list of /platform/qr for the staff app. The pictures come from GET /api/platform/restaurants/[id]/qr. */
import { requireSuperAdminApi } from '@/server/api-auth';
import { loadPlatformQr } from '@/server/platform-qr';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { groups, totals } = await loadPlatformQr({ images: false });
  return Response.json({
    totals,
    restaurants: groups.map((g) => ({
      id: g.restaurant.id, name: g.restaurant.name, slug: g.restaurant.slug, scans: g.scans, missing: !g.hasRestaurantQr,
      codes: g.qrs.length,
      branches: g.restaurant.branches.map((b) => ({ id: b.id, name: b.name, city: b.city, hasQr: g.branchQrIds.has(b.id) })),
    })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
