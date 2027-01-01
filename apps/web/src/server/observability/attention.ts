/**
 * What the check from outside the server must know: push and e-mail alerts are sent by this site's own jobs,
 * so when the jobs stop, or nobody has alerts switched on, only that check can still tell someone.
 * Both public health checks use this, so they never disagree about it.
 */
import { prisma } from '../db';
import { isProductionInstance } from './q-infra';

/** obs-alerts runs every minute. */
const JOBS_STOPPED_MIN = 10;

export async function needsAttention(now = new Date()): Promise<'jobs_stopped' | 'critical_alert' | null> {
  if (!isProductionInstance()) return null;
  const since = new Date(now.getTime() - JOBS_STOPPED_MIN * 60_000);
  const [ran, critical] = await Promise.all([
    prisma.obsJobRun.findFirst({ where: { job: 'obs-alerts', status: 'SUCCESS', startedAt: { gte: since } }, select: { id: true } }),
    prisma.obsAlert.findFirst({
      where: { state: 'FIRING', severity: 'CRITICAL', acknowledgedAt: null },
      select: { id: true },
    }),
  ]);
  return !ran ? 'jobs_stopped' : critical ? 'critical_alert' : null;
}
