/**
 * POST /api/platform/escalations/scan
 * Triggers the stuck-order detector. Designed to be called from:
 *   - a 1-minute server-side cron
 *   - the live-ops dashboard's "Scan now" button
 *   - or an external Uptime-Kuma-style monitor that pings this endpoint
 *
 * Auth: a session with ops:write OR x-internal-secret header matching env.
 */
import { NextRequest } from 'next/server';
import { runEscalationScan } from '@/server/escalations';
import { parkSuspendedRiders } from '@/server/rider-suspension';
import { log } from '@/server/log';
import { auth } from '@/server/auth';
import { can } from '@/server/permissions';
import { secretMatches } from '@/server/http/secret-compare';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const internalSecret = process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get('x-internal-secret');
  const session = await auth();
  const allowed = secretMatches(headerSecret, internalSecret) || can(session?.user?.role, 'ops:write');
  if (!allowed) return new Response('Forbidden', { status: 403 });
  await parkSuspendedRiders().catch((e) => log.error({ err: (e as Error).message }, 'suspended rider check failed'));
  const result = await runEscalationScan();
  return Response.json({ ok: true, ...result, at: new Date().toISOString() });
}
