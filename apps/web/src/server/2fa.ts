/**
 * Platform-level security: TOTP 2FA, IP allowlist, and lockout settings for
 * the SUPER_ADMIN login flow.
 *
 * Storage trick:
 *   We piggy-back on the existing `IntegrationCredential` table (which already
 *   has AES-256-GCM at-rest encryption via `encryptJSON` / `decryptJSON`)
 *   under a synthetic provider `PLATFORM_2FA`. The row is keyed on a sentinel
 *   restaurantId `__platform__` (lazily upserted so the FK is satisfied).
 *
 * Stored JSON shape (encrypted in `configEncrypted`):
 *   {
 *     totpSecret?:   string;   // base32, active (verified) secret
 *     totpPending?:  string;   // base32, pending secret awaiting first /verify
 *     allowlist?:    string[]; // raw IPs or CIDR strings, one per line
 *     lockoutMinutes?: number; // how long to lock an email after 5 failed attempts
 *   }
 *
 * Secrets MUST NEVER leak to the client beyond the initial setup flow.
 */

import { authenticator } from 'otplib';
import { ipLimitKey } from './http/client-ip';
import { isBreakGlassEmail } from './user-totp';
import { prisma } from './db';
import { log } from './log';
import { encryptJSON, decryptJSON } from './crypto';
import { IntegrationStatus, RestaurantStatus, type IntegrationProvider } from '@prisma/client';

// `PLATFORM_2FA` is declared in schema.prisma but the generated client may not
// be regenerated yet in some environments. Use a typed-cast constant so it
// works regardless and is single-source.
const PROVIDER_2FA = 'PLATFORM_2FA' as IntegrationProvider;

export const PLATFORM_RESTAURANT_ID = '__platform__';

export interface PlatformSecurity {
  totpSecret?: string;
  totpPending?: string;
  allowlist?: string[];
  lockoutMinutes?: number;
  // Platform-wide customer discovery radius (km). Stored here to avoid a
  // dedicated settings table/migration; it is NOT a secret. Read/written via
  // server/platform-settings.ts. Defaults applied there when unset.
  discoveryRadiusKm?: number;
  // Training: block riders from going online until required shift-blocking
  // (safety) modules are passed. Default off. Read via platform-settings.ts.
  trainingShiftGate?: boolean;
  // Dispatch telemetry: JIT rider invitations (default OFF) + tuning. Not a
  // secret. Read/written via server/dispatch/settings.ts (clamps + defaults).
  dispatchJit?: {
    enabled?: boolean;
    bufferMin?: number;
    roadFactor?: number;
    speedKph?: number;
    rangeKm?: number;
    promiseSlaMin?: number;
  };
}

/** Make sure the sentinel Restaurant row exists so the FK on IntegrationCredential holds. */
export async function ensurePlatformRestaurant(): Promise<void> {
  // Need a non-null ownerUserId. Find or fall back to first SUPER_ADMIN.
  const existing = await prisma.restaurant.findUnique({ where: { id: PLATFORM_RESTAURANT_ID } });
  if (existing) return;
  const owner = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
  if (!owner) throw new Error('Cannot bootstrap platform security: no SUPER_ADMIN user exists.');
  await prisma.restaurant.upsert({
    where: { id: PLATFORM_RESTAURANT_ID },
    update: {},
    create: {
      id: PLATFORM_RESTAURANT_ID,
      slug: '__platform__',
      name: 'Platform (internal)',
      ownerUserId: owner.id,
      status: RestaurantStatus.SUSPENDED // never serves orders
    }
  });
}

/**
 * Saved platform settings; `{}` when none were ever saved. THROWS when a saved
 * row cannot be decrypted, so a security check can refuse instead of treating
 * "unreadable" as "no allowlist", and a save cannot overwrite what is there.
 */
export async function getPlatformSecurity(): Promise<PlatformSecurity> {
  // Cached: hit on every authenticated request to check IP allowlist / TOTP.
  // Invalidation happens in setPlatformSecurity (below) via the same tag.
  const { wrap, keys } = await import('./cache');
  const cached = await wrap<PlatformSecurity>(
    [keys.platformSecurity()],
    { ttlMs: 5 * 60_000, staleMs: 30_000, tags: ['platform:security'], label: 'platform.security' },
    async () => {
      const row = await prisma.integrationCredential.findUnique({
        where: {
          restaurantId_provider: {
            restaurantId: PLATFORM_RESTAURANT_ID,
            provider: PROVIDER_2FA
          }
        }
      });
      if (!row) return {} as PlatformSecurity;
      try {
        return decryptJSON<PlatformSecurity>(row.configEncrypted);
      } catch {
        return null; // unreadable: cached briefly, thrown below
      }
    },
  );
  if (!cached) throw new Error('Platform security settings cannot be decrypted. Restore INTEGRATION_ENCRYPTION_KEY.');
  return cached;
}

export async function setPlatformSecurity(input: PlatformSecurity): Promise<void> {
  await ensurePlatformRestaurant();
  const current = await getPlatformSecurity();
  const merged: PlatformSecurity = { ...current, ...input };
  // Strip undefined keys so they don't get persisted as `undefined`.
  (Object.keys(merged) as (keyof PlatformSecurity)[]).forEach((k) => {
    if (merged[k] === undefined) delete merged[k];
  });
  const enc = encryptJSON(merged);
  await prisma.integrationCredential.upsert({
    where: {
      restaurantId_provider: {
        restaurantId: PLATFORM_RESTAURANT_ID,
        provider: PROVIDER_2FA
      }
    },
    update: {
      configEncrypted: enc,
      status: merged.totpSecret ? IntegrationStatus.CONNECTED : IntegrationStatus.DISCONNECTED,
      summary: {
        totpEnabled: Boolean(merged.totpSecret),
        allowlistCount: merged.allowlist?.length ?? 0,
        lockoutMinutes: merged.lockoutMinutes ?? null
      }
    },
    create: {
      restaurantId: PLATFORM_RESTAURANT_ID,
      provider: PROVIDER_2FA,
      configEncrypted: enc,
      status: merged.totpSecret ? IntegrationStatus.CONNECTED : IntegrationStatus.DISCONNECTED,
      summary: {
        totpEnabled: Boolean(merged.totpSecret),
        allowlistCount: merged.allowlist?.length ?? 0,
        lockoutMinutes: merged.lockoutMinutes ?? null
      }
    }
  });
  // Invalidate the cached read so the very next auth check sees the new IP
  // allowlist / TOTP secret / lockout window — security changes can't lag.
  const { invalidateTag } = await import('./cache');
  await invalidateTag('platform:security');
}

// +/-1 step (30s) clock-drift tolerance. Do not widen beyond 1.
authenticator.options = { ...authenticator.options, window: 1 };

export function verifyTotp(secret: string, token: string): boolean {
  if (!secret || !token) return false;
  try {
    return authenticator.check(token.trim(), secret);
  } catch {
    return false;
  }
}

export function generateTotpSecret(): string {
  return authenticator.generateSecret();
}

export function buildOtpAuthUrl(secret: string, account: string, issuer = 'Restaurant Manager'): string {
  return authenticator.keyuri(account, issuer, secret);
}

// ─────────────────────────────────────────────────────────────────────────────
//  IP allowlist matching (supports plain IPv4 + CIDR like 10.0.0.0/8)
// ─────────────────────────────────────────────────────────────────────────────

function ipv4ToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    const v = Number(p);
    if (!Number.isInteger(v) || v < 0 || v > 255) return null;
    n = (n << 8) + v;
  }
  return n >>> 0;
}

export function ipMatchesAllowlist(ip: string, allowlist: string[]): boolean {
  if (!allowlist || allowlist.length === 0) return true; // empty list = no restriction
  const cleanIp = ip.split(',')[0]!.trim().replace(/^::ffff:/, '');
  const ipNum = ipv4ToInt(cleanIp);
  for (const raw of allowlist) {
    const entry = raw.trim();
    if (!entry) continue;
    if (!entry.includes('/')) {
      if (entry === cleanIp) return true;
      continue;
    }
    const [base, maskStr] = entry.split('/');
    const mask = Number(maskStr);
    if (!Number.isInteger(mask) || mask < 0 || mask > 32 || ipNum === null) continue;
    const baseNum = ipv4ToInt(base!);
    if (baseNum === null) continue;
    const maskBits = mask === 0 ? 0 : (~0 << (32 - mask)) >>> 0;
    if ((ipNum & maskBits) === (baseNum & maskBits)) return true;
  }
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Login-attempt tracker — persisted in LoginLockout (keyed by lower-cased
//  email, whether or not the account exists) so a deploy/restart or another
//  PM2 instance cannot reset a lockout, and a super admin's Unlock clears it
//  everywhere. DB errors fail OPEN (logged): a blip must not lock everyone out.
//
//  Two counters per email: `email|ip` locks after 5 failures, so one stranger's
//  typing locks out only their own network and not the account's owner; the
//  email-wide counter locks after 50, which stops guessing spread over many IPs.
// ─────────────────────────────────────────────────────────────────────────────

const FAILURE_WINDOW_MS = 10 * 60_000;
const MAX_FAILURES = 5;
const MAX_FAILURES_ALL_IPS = 50;

/**
 * The counters for one attempt. Without an IP the email-wide row keeps the strict
 * limit. Break-glass emails skip only the email-wide counter, so strangers cannot
 * lock out the last way in; their per-network limit still applies.
 */
function lockoutKeys(email: string, ip?: string | null): { key: string; max: number }[] {
  if (!ip) return [{ key: email, max: MAX_FAILURES }];
  const perIp = { key: `${email}|${ipLimitKey(ip)}`, max: MAX_FAILURES };
  return isBreakGlassEmail(email) ? [perIp] : [perIp, { key: email, max: MAX_FAILURES_ALL_IPS }];
}

export async function isLockedOut(email: string, ip?: string | null): Promise<boolean> {
  return (await lockoutRemainingMs(email, ip)) > 0;
}

/** Milliseconds left on an active lockout for `email` from `ip` (0 when not locked). */
export async function lockoutRemainingMs(email: string, ip?: string | null): Promise<number> {
  try {
    const rows = await Promise.all(lockoutKeys(email, ip).map(({ key }) => prisma.loginLockout.findUnique({ where: { email: key } })));
    return Math.max(0, ...rows.map((r) => (r?.lockedUntil ? r.lockedUntil.getTime() - Date.now() : 0)));
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'login lockout read failed; failing open');
    return 0;
  }
}

export async function recordLoginFailure(email: string, lockoutMinutes: number, ip?: string | null): Promise<void> {
  try {
    const now = new Date();
    for (const { key, max } of lockoutKeys(email, ip)) {
      // Counted by the database, so parallel guesses cannot overwrite each other's count.
      await prisma.loginLockout.deleteMany({ where: { email: key, firstFailureAt: { lt: new Date(now.getTime() - FAILURE_WINDOW_MS) } } });
      const { failures } = await prisma.loginLockout.upsert({
        where: { email: key },
        create: { email: key, failures: 1, firstFailureAt: now },
        update: { failures: { increment: 1 } },
      });
      if (failures >= max) {
        const lockedUntil = new Date(now.getTime() + Math.max(1, lockoutMinutes) * 60_000);
        await prisma.loginLockout.update({ where: { email: key }, data: { lockedUntil } });
      }
    }
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'login lockout write failed');
  }
}

/** Clears the email's lockout from every IP (successful sign-in, password reset, super-admin Unlock). */
export async function recordLoginSuccess(email: string): Promise<void> {
  try {
    await prisma.loginLockout.deleteMany({ where: { OR: [{ email }, { email: { startsWith: `${email}|` } }] } });
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'login lockout clear failed');
  }
}
