/** GET /api/app/admin/reports/activity: /admin/activity for the staff app, each change as a sentence. */
import { activityText } from '@/lib/activity-text';
import { loadRestaurantActivity } from '@/server/restaurant-activity';
import { tenantAdminOrError } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const rows = await loadRestaurantActivity(restaurant.id);
  return Response.json({
    rows: rows.map((r) => ({
      id: r.id, action: r.action, at: r.createdAt, role: r.actorRole ?? 'ADMIN',
      text: activityText(r, r.actorName ?? r.actorEmail ?? 'Someone'),
      // The page shows a change only when it has both sides.
      ...(r.before != null && r.after != null ? { before: r.before, after: r.after } : {}),
    })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
