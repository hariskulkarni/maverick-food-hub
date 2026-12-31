/**
 * Retention for every observability table (run daily by the obs-retention job).
 *   per-minute aggregates 30d · error groups 14d (by last seen) · job runs 90d ·
 *   resolved alerts 90d · probe history 7d · expired mutes · menu undo history 30d ·
 *   bug reports and their pictures 180d.
 * Also closes job runs stuck in RUNNING (process restarted mid-run) and takes the
 * daily table-size snapshot used for growth tracking.
 * Also prunes rider insights data (GPS breadcrumbs, status events, device
 * context) — see src/server/rider-insights/retention.ts.
 * Old personal data (messages, sessions, login codes) goes only when a super admin
 * has switched that on — see src/server/data-retention.ts.
 */
import { prisma } from '../db';
import { snapshotTableSizes } from './q-infra';
import { runRiderInsightsRetention } from '../rider-insights/retention';
import { runDataRetention } from '../data-retention';
import { snapshotCutoff } from '../menu-history';
import { pruneBugReports } from '../bug-reports';
import { log } from '../log';

export const RETENTION_DAYS = { requestMinutes: 30, eventMinutes: 30, errors: 14, jobRuns: 90, alerts: 90, probeEvents: 7 } as const;

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);

export async function runRetention() {
  const [req, evt, errs, jobs, alerts, probes, mutes, debounce, stale] = await Promise.all([
    prisma.obsRequestMinute.deleteMany({ where: { minute: { lt: daysAgo(RETENTION_DAYS.requestMinutes) } } }),
    prisma.obsEventMinute.deleteMany({ where: { minute: { lt: daysAgo(RETENTION_DAYS.eventMinutes) } } }),
    prisma.obsErrorLog.deleteMany({ where: { lastSeenAt: { lt: daysAgo(RETENTION_DAYS.errors) } } }),
    prisma.obsJobRun.deleteMany({ where: { startedAt: { lt: daysAgo(RETENTION_DAYS.jobRuns) } } }),
    prisma.obsAlert.deleteMany({ where: { state: 'RESOLVED', resolvedAt: { lt: daysAgo(RETENTION_DAYS.alerts) } } }),
    prisma.obsProbeEvent.deleteMany({ where: { at: { lt: daysAgo(RETENTION_DAYS.probeEvents) } } }),
    prisma.obsAlertMute.deleteMany({ where: { until: { lt: new Date() } } }),
    prisma.alertDebounce.deleteMany({ where: { entityType: 'ObsAlert', lastSentAt: { lt: daysAgo(7) } } }),
    prisma.obsJobRun.updateMany({
      where: { status: 'RUNNING', startedAt: { lt: new Date(Date.now() - 2 * 3_600_000) } },
      data: { status: 'FAILED', error: 'No completion recorded (process restart or timeout)', finishedAt: new Date() },
    }),
  ]);
  // Isolated: a rider-insights failure must not stop observability pruning.
  const riderInsights = await runRiderInsightsRetention().catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }));
  const personalData = await runDataRetention().catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }));
  // Each bulk action already prunes its own branch; this covers branches with none since.
  const menuHistory = await prisma.menuSnapshot.deleteMany({ where: { createdAt: { lt: snapshotCutoff() } } });
  const bugReports = await pruneBugReports().catch((e: unknown) => {
    log.error({ err: e }, 'bug report clean-up failed');
    return 0;
  });
  await snapshotTableSizes();
  return {
    riderInsights,
    personalData,
    deleted: {
      requestMinutes: req.count,
      eventMinutes: evt.count,
      errors: errs.count,
      jobRuns: jobs.count,
      alerts: alerts.count,
      probeEvents: probes.count,
      mutes: mutes.count,
      debounce: debounce.count,
      menuHistory: menuHistory.count,
      bugReports,
    },
    staleRunsClosed: stale.count,
  };
}
