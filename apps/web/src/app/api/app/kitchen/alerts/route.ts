/** GET /api/app/kitchen/alerts?since=<cursor of the last answer> — asked every 5 seconds by the alarm of each kitchen tablet. */
import type { NextRequest } from 'next/server';
import { forbidden } from '@/server/api-auth';
import { rateLimit } from '@/server/http/rate-limit';
import { kitchenScope, loadKitchenAlerts, noStore, requireKitchen, tabletEnds } from '@/server/kitchen-app';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await requireKitchen();
  if (session instanceof Response) {
    // The middleware does not count this path per IP (isPerTabletPath).
    const rl = await rateLimit(req, { name: 'kitchen-alerts-refused', limit: 120, windowMs: 60_000 });
    return rl.ok ? session : rl.response;
  }
  // Per tablet: all tablets of a kitchen share one address.
  const rl = await rateLimit(req, { name: 'kitchen-alerts', key: session.sid ?? session.user.id, ignoreIp: true, limit: 60, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  const now = new Date();
  const since = new Date(req.nextUrl.searchParams.get('since') ?? '');
  const [scope, ends] = await Promise.all([kitchenScope(session.user.id), tabletEnds(session.sid)]);
  if (!scope) return forbidden('This login has no restaurant that is open for work. Ask your restaurant admin.');
  const feed = await loadKitchenAlerts(session.user.id, scope, Number.isNaN(+since) ? null : since, now);
  return noStore({ now: now.toISOString(), ends, settings: { sounds: scope.settings.sounds }, ...feed, cursor: now.toISOString() });
}
