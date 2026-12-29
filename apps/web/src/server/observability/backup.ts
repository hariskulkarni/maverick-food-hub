/**
 * Age and result of the nightly backup. deploy/backup.sh writes the PlatformFlag row
 * `last-backup`: `at` = last good backup, `ok` = whether the latest run fully succeeded.
 */
import { prisma } from '../db';

/** Nightly run plus slack; server-ops.sh backup-status uses the same number. */
export const BACKUP_STALE_HOURS = 30;

export type BackupStatus = 'ok' | 'failed' | 'stale' | 'never';

/** Pure: judge the row's value. */
export function judgeBackup(value: unknown, now: Date = new Date()): { status: BackupStatus; ageHours: number | null } {
  const v = (value ?? {}) as { ok?: unknown; at?: unknown };
  const at = typeof v.at === 'string' ? Date.parse(v.at) : NaN;
  if (Number.isNaN(at)) return { status: v.ok === false ? 'failed' : 'never', ageHours: null };
  const ageHours = Math.floor((now.getTime() - at) / 3_600_000);
  if (ageHours >= BACKUP_STALE_HOURS) return { status: 'stale', ageHours };
  return { status: v.ok === true ? 'ok' : 'failed', ageHours };
}

export async function backupHealth() {
  const row = await prisma.platformFlag.findUnique({ where: { key: 'last-backup' } });
  return judgeBackup(row?.value);
}
