/**
 * POST /api/platform/jobs/safety-alerts/run — every 2 minutes.
 * Raises/auto-resolves rider safety & anomaly escalations (route deviation,
 * ETA breach, long wait at restaurant, prolonged signal loss) on
 * /platform/live-ops. Operational location/status data only. Debounced per
 * assignment; each type toggleable via platform safety-alert settings.
 * Also repeats unacknowledged SOS alerts and runs the assignment watchdog
 * (unaccepted assignments, ready orders with no rider).
 * Auth: x-internal-secret (constant-time) OR SUPER_ADMIN session.
 */
import { NextRequest } from 'next/server';
import { jobAllowed } from '@/server/reviews/cron-auth';
import { runSafetyAlertsSweep } from '@/server/safety/alerts';
import { runSosEscalation } from '@/server/safety/sos';
import { runAssignmentWatchdog } from '@/server/dispatch/watchdog';
import { log } from '@/server/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!(await jobAllowed(req))) return Response.json({ error: 'Forbidden' }, { status: 403 });
  // Independent sweeps, SOS first: one failing must not stop the others.
  const guard = <T,>(name: string, run: () => Promise<T>) =>
    run().catch((e) => {
      log.error({ err: (e as Error).message, sweep: name }, 'safety job sweep failed');
      return { error: true as const };
    });
  const sos = await guard('sos', runSosEscalation);
  const watchdog = await guard('watchdog', runAssignmentWatchdog);
  const result = await runSafetyAlertsSweep();
  return Response.json({ ok: true, ...result, sos, watchdog, at: new Date().toISOString() });
}

export const GET = POST;
