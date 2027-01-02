/** What /platform/security shows, for the page and the staff app. The secret of the authenticator never leaves the server. */
import { prisma } from '@/server/db';
import { getPlatformSecurity } from '@/server/2fa';
import { getOtpMode, otpDemoAllowed } from '@/server/otp';
import { dataRetentionEnabled, previewDataRetention } from '@/server/data-retention';
import {
  getDiscoveryRadiusKm,
  MIN_DISCOVERY_RADIUS_KM,
  MAX_DISCOVERY_RADIUS_KM,
  DEFAULT_DISCOVERY_RADIUS_KM
} from '@/server/platform-settings';

export async function loadPlatformSecurity() {
  const sec = await getPlatformSecurity();
  const [radiusKm, otpMode, retentionOn, retentionRows, failures] = await Promise.all([
    getDiscoveryRadiusKm(),
    getOtpMode(),
    dataRetentionEnabled(),
    previewDataRetention(),
    prisma.auditLog.findMany({
      where: { action: { in: ['auth.login.failed', 'auth.login.locked'] } },
      orderBy: { createdAt: 'desc' },
      take: 25
    })
  ]);
  return {
    totpEnabled: Boolean(sec.totpSecret),
    allowlist: sec.allowlist ?? [],
    lockoutMinutes: sec.lockoutMinutes ?? 15,
    discovery: { radiusKm, min: MIN_DISCOVERY_RADIUS_KM, max: MAX_DISCOVERY_RADIUS_KM, default: DEFAULT_DISCOVERY_RADIUS_KM },
    otpMode,
    otpDemo: otpDemoAllowed(),
    retentionOn,
    retentionRows,
    recentFailures: failures.map((row) => {
      const after = (row.after ?? {}) as Record<string, unknown>;
      return {
        id: row.id,
        createdAt: row.createdAt,
        reason: String(after.reason ?? (row.action === 'auth.login.locked' ? 'locked_out' : 'unknown')),
        who: row.actorId ?? String(after.email ?? '—'),
        ip: row.ipAddress ?? String(after.ip ?? '—')
      };
    })
  };
}
