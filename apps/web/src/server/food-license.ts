/**
 * Food-license (FSSAI) expiry helpers — shared by the admin banner, the daily
 * alert sweep, the branch form badge, and the public storefront footer.
 *
 * A licence is "expiring soon" when its expiry is within EXPIRY_WARN_DAYS. The
 * FSSAI Form-C itself instructs licensees to apply for renewal at least 30 days
 * before expiry, so 30 is the default warning window.
 *
 * Pure functions only (no DB / no React) so they can be reused on the server,
 * in the client form, and unit-tested without a database.
 */

import { validateFssai } from '@/lib/onboarding/validators';
import { formatIst, istDayKey, istStartOfDay } from '@/lib/ist';

/** Days before expiry at which we start warning (FSSAI renewal lead time). */
export const EXPIRY_WARN_DAYS = 30;

export type LicenseState = 'none' | 'unchecked' | 'valid' | 'expiring' | 'expired';

export interface LicenseStatus {
  state: LicenseState;
  /** Whole days until expiry. Negative ⇒ already expired. null ⇒ no expiry set. */
  daysLeft: number | null;
  /** Convenience flag for callers that only care about "needs attention". */
  needsAttention: boolean;
}

/**
 * Resolve a licence's status from its expiry date. Since March 2026 a licence can have no end date.
 *
 * @param expiresOn  the licence expiry (Date | ISO string | null)
 * @param hasNumber  whether a licence number has been captured at all. A branch
 *                   with neither a number nor a date is `'none'` (nothing to
 *                   warn about).
 * @param checkedOn  the day it was seen as active on FoSCoS. A number with no
 *                   expiry is `'valid'` with it and `'unchecked'` without it.
 * @param now        injectable clock for tests
 */
export function licenseStatus(
  expiresOn: Date | string | null | undefined,
  hasNumber: boolean,
  checkedOn: Date | string | null | undefined,
  now: Date = new Date()
): LicenseStatus {
  const undated: LicenseStatus = { state: !hasNumber ? 'none' : checkedOn ? 'valid' : 'unchecked', daysLeft: null, needsAttention: false };
  if (!expiresOn) return undated;
  const exp = typeof expiresOn === 'string' ? new Date(expiresOn) : expiresOn;
  if (Number.isNaN(exp.getTime())) return undated;

  // Compare at day granularity (India midnight-to-midnight) so "expires today" reads
  // as 0 days left rather than a fractional value.
  const daysLeft = Math.round((istStartOfDay(exp).getTime() - istStartOfDay(now).getTime()) / 86_400_000);

  if (daysLeft < 0) return { state: 'expired', daysLeft, needsAttention: true };
  if (daysLeft <= EXPIRY_WARN_DAYS) return { state: 'expiring', daysLeft, needsAttention: true };
  return { state: 'valid', daysLeft, needsAttention: false };
}

/** Short human label e.g. "Expires in 12 days" / "Expired 3 days ago". */
export function licenseStatusLabel(s: LicenseStatus): string {
  switch (s.state) {
    case 'none':
      return 'No licence on file';
    case 'unchecked':
      return 'No end date and no FoSCoS check';
    case 'expired': {
      const d = Math.abs(s.daysLeft ?? 0);
      return d === 0 ? 'Expired today' : `Expired ${d} day${d === 1 ? '' : 's'} ago`;
    }
    case 'expiring': {
      const d = s.daysLeft ?? 0;
      return d === 0 ? 'Expires today' : `Expires in ${d} day${d === 1 ? '' : 's'}`;
    }
    case 'valid':
    default:
      return s.daysLeft == null ? 'Valid, no end date' : `Valid · ${s.daysLeft} days left`;
  }
}

/**
 * Why this licence does not allow a restaurant to be live, or null when it does:
 * a well-formed number plus an expiry date that has not passed (India time), or
 * plus the day it was seen as active on FoSCoS when it has no end date.
 */
export function fssaiBlocker(number: string | null | undefined, expiresOn: Date | string | null | undefined, checkedOn: Date | string | null | undefined, now: Date = new Date()): string | null {
  const bad = validateFssai(number);
  if (bad) return number?.trim() ? bad : 'FSSAI number missing';
  const exp = expiresOn ? new Date(expiresOn) : null;
  if (!exp || Number.isNaN(exp.getTime())) {
    const checked = checkedOn ? new Date(checkedOn) : null;
    if (!checked || Number.isNaN(checked.getTime())) return 'FSSAI expiry date missing, and no FoSCoS check';
    return istDayKey(checked) > istDayKey(now) ? 'The FoSCoS check date cannot be in the future' : null;
  }
  return istDayKey(exp) < istDayKey(now) ? `FSSAI licence expired on ${formatIst(exp, { dateStyle: 'medium' })}` : null;
}

/**
 * First blocker over a restaurant's active branches (a licence is per premises),
 * naming the branch. A group parent whose outlets trade has no branch of its own.
 */
export function restaurantFssaiBlocker(
  allBranches: { name: string; isActive: boolean; fssaiLicenseNumber: string | null; fssaiExpiresOn: Date | string | null; fssaiCheckedOn: Date | string | null }[],
  hasOutlets = false,
  now: Date = new Date()
): string | null {
  const branches = allBranches.filter((b) => b.isActive);
  if (branches.length === 0) return hasOutlets ? null : 'No active branch on file';
  for (const b of branches) {
    const why = fssaiBlocker(b.fssaiLicenseNumber, b.fssaiExpiresOn, b.fssaiCheckedOn, now);
    if (why) return branches.length > 1 ? `${b.name}: ${why}` : why;
  }
  return null;
}
