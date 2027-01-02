/** The snapshot of /platform/system-health, for the page and the staff app. */
import { backupHealth } from '@/server/observability/backup';
import { prisma } from '@/server/db';
import { deploymentSummary } from '@/server/feature-flags';

export interface IntegrationHealthRow {
  provider: string;
  count: number;
  connected: number;
  failed: number;
  lastTestedAt: Date | null;
  lastError: string | null;
}

async function probeDb(): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  const t0 = Date.now();
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    return { ok: true, latencyMs: Date.now() - t0 };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

async function integrationHealth(): Promise<IntegrationHealthRow[]> {
  // Bucket integrations by provider so we can show one row per kind.
  const rows = await prisma.integrationCredential.findMany({
    select: { provider: true, status: true, lastTestedAt: true, lastError: true }
  });
  const byProvider = new Map<string, IntegrationHealthRow>();
  for (const r of rows) {
    const key = String(r.provider);
    const row = byProvider.get(key) ?? {
      provider: key, count: 0, connected: 0, failed: 0, lastTestedAt: null, lastError: null
    };
    row.count += 1;
    if (r.status === 'CONNECTED') row.connected += 1;
    if (r.status === 'FAILED') row.failed += 1;
    if (r.lastTestedAt && (!row.lastTestedAt || r.lastTestedAt > row.lastTestedAt)) {
      row.lastTestedAt = r.lastTestedAt;
    }
    if (r.status === 'FAILED' && r.lastError && !row.lastError) row.lastError = r.lastError;
    byProvider.set(key, row);
  }
  return Array.from(byProvider.values()).sort((a, b) => a.provider.localeCompare(b.provider));
}

export async function loadSystemHealth() {
  // The same open errors as the Observability overview.
  const open = { resolvedAt: null, lastSeenAt: { gte: new Date(Date.now() - 86_400_000) } };
  const [db, recentErrors, errorCount, integrations, lastBackup] = await Promise.all([
    probeDb(),
    prisma.obsErrorLog.findMany({ where: open, orderBy: { lastSeenAt: 'desc' }, take: 20, select: { id: true, level: true, source: true, message: true, lastSeenAt: true } }),
    prisma.obsErrorLog.count({ where: open }),
    integrationHealth(),
    backupHealth()
  ]);

  return {
    db, recentErrors, errorCount, integrations, lastBackup,
    summary: deploymentSummary(), uptime: process.uptime(), nodeVersion: process.version, rss: process.memoryUsage().rss
  };
}
