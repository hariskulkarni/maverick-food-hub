/** Rules and words of the rider pages (app/p/fleet). Nothing native is imported here: the tests of apps/web compare them with the website. */
import { dateFromTyped, dateToTyped } from './map-core';
import type { Tone } from './tone';

// ── Numbers and times that a person types ───────────────────────────────────
/** What is wrong with a typed number, or null. */
export function numberProblem(text: string, min: number, max: number, whole = false): string | null {
  const s = text.trim();
  const n = Number(s);
  if (!/^-?\d+(\.\d+)?$/.test(s) || (whole && !Number.isInteger(n))) return whole ? 'Enter a whole number.' : 'Enter a number.';
  return n < min || n > max ? `Must be between ${min} and ${max}.` : null;
}

/** A day as typed (day/month/year) and minutes after midnight, India time. An empty day means no time was chosen. */
export interface When { d: string; m: number }
const IST_MS = 330 * 60_000;
export function whenOf(iso: string | null | undefined): When {
  if (!iso) return { d: '', m: 0 };
  const t = new Date(Date.parse(iso) + IST_MS);
  return { d: dateToTyped(t.toISOString()), m: t.getUTCHours() * 60 + t.getUTCMinutes() };
}
/** Null: no time chosen. Undefined: the day cannot be read. */
export function whenIso(w: When): string | null | undefined {
  if (!w.d.trim()) return null;
  const day = dateFromTyped(w.d);
  return day ? new Date(Date.parse(`${day}T00:00:00Z`) + w.m * 60_000 - IST_MS).toISOString() : undefined;
}
export const todayIst = (now = Date.now()) => new Date(now + IST_MS).toISOString().slice(0, 10);

export function spanText(ms: number): string {
  if (!ms || ms < 60_000) return ms > 0 ? 'under 1 min' : '0 min';
  const m = Math.round(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}
export const metres = (m: number) => `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km`;
export const words = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

// ── Documents ───────────────────────────────────────────────────────────────
export const KYC_TYPE: Record<string, string> = { AADHAAR: 'Aadhaar', DRIVING_LICENSE: 'Driving licence', VEHICLE_INSURANCE: 'Vehicle insurance', VEHICLE_RC: 'Vehicle RC', PAN_CARD: 'PAN' };
export const KYC_STATUS: Record<string, { text: string; tone: Tone }> = {
  PENDING: { text: 'Pending', tone: 'warning' }, APPROVED: { text: 'Approved', tone: 'success' }, REJECTED: { text: 'Rejected', tone: 'danger' }, EXPIRED: { text: 'Expired', tone: 'neutral' },
};
const MASK: Record<string, string> = { AADHAAR: 'XXXX XXXX ', PAN_CARD: 'XXXXX', DRIVING_LICENSE: 'XX-XX-XXXX-', VEHICLE_RC: 'XX XX XXXX ' };
export const maskNumber = (type: string, last4: string | null) => (last4 ? `${MASK[type] ?? '••••'}${last4}` : '—');
/** A document counts up to and including its last day, India time. */
export const isExpired = (expiresOn: string | null, now = Date.now()) => !!expiresOn && expiresOn.slice(0, 10) < todayIst(now);

// ── Tiers ───────────────────────────────────────────────────────────────────
export type Tier = 'PLATINUM' | 'GOLD' | 'SILVER' | 'BRONZE';
export const TIERS: Tier[] = ['PLATINUM', 'GOLD', 'SILVER', 'BRONZE'];
export interface TierRow { id: string; name: string | null; phone: string | null; riderType: string; totalDeliveries: number; rating: number | null; totalEarnings: number; tier: Tier }
export type TierSort = 'tier' | 'name' | 'deliveries' | 'rating' | 'earnings';
const SORT: Record<TierSort, (a: TierRow, b: TierRow) => number> = {
  tier: (a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier),
  name: (a, b) => (a.name ?? a.phone ?? '').localeCompare(b.name ?? b.phone ?? ''),
  deliveries: (a, b) => b.totalDeliveries - a.totalDeliveries,
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0),
  earnings: (a, b) => b.totalEarnings - a.totalEarnings,
};
/** The best first; names from A. */
export const sortTiers = (rows: TierRow[], by: TierSort) => [...rows].sort(SORT[by]);

// ── Referrals ───────────────────────────────────────────────────────────────
export type Referral = 'PENDING' | 'SIGNED_UP' | 'QUALIFIED' | 'REWARDED';
export const REFERRAL: Record<Referral, { text: string; tone: Tone; next: Referral | null; step: string }> = {
  REWARDED: { text: 'Rewarded', tone: 'success', next: null, step: '' },
  QUALIFIED: { text: 'Qualified', tone: 'info', next: 'REWARDED', step: 'Reward and pay bonus' },
  SIGNED_UP: { text: 'Signed up', tone: 'warning', next: 'QUALIFIED', step: 'Mark qualified' },
  PENDING: { text: 'Pending', tone: 'neutral', next: 'SIGNED_UP', step: 'Mark signed up' },
};

// ── Travelled way ───────────────────────────────────────────────────────────
export interface WayPoint { lat: number; lng: number; t: number; speedKph: number | null }
/** The way in parts: a new part starts after each silence. The points may be thinned, so a silence can lie between any two of them. */
export function splitAtGaps<P extends { t: number }>(points: P[], gaps: [number, number][]): P[][] {
  const parts: P[][] = [];
  points.forEach((p, i) => {
    const prev = points[i - 1];
    if (!prev || gaps.some(([from, to]) => from >= prev.t && from < p.t && to > prev.t)) parts.push([p]);
    else parts[parts.length - 1].push(p);
  });
  return parts;
}
/** An order event sits where the rider was at the first point after it. */
export const pointAt = (points: { t: number }[], t: number) => { const i = points.findIndex((p) => p.t >= t); return i < 0 ? points.length - 1 : i; };
/** The silence that starts at this point, before the next one. */
export const gapAfter = (points: { t: number }[], i: number, gaps: [number, number][]) =>
  points[i] && points[i + 1] ? gaps.find(([from, to]) => from >= points[i].t && from < points[i + 1].t && to > points[i].t) : undefined;

export const VERDICT: Record<string, string> = { MEETS_DEVICE_INTEGRITY: 'Device check passed', MEETS_BASIC_INTEGRITY: 'Only the basic check passed', FAILED: 'Device check failed', UNEVALUATED: 'Not checked' };
/** What the position check noticed. */
export const STRANGE: Record<string, string> = {
  MOCK_FLAG: 'The phone said the position is not real', TELEPORT: 'Jumped to a far place', IMPOSSIBLE_SPEED: 'Moved too fast', REPEAT_COORD: 'The same place again and again',
  ROUND_ACCURACY: 'The accuracy is always the same', FROZEN: 'The position stood still', CLOCK_SKEW: 'The clock of the phone is wrong', INTEGRITY_FAILED: 'Device check failed',
};
export const CHECKED: Record<string, string> = { CLEAR: 'Nothing found', FLAGGED: 'To look at', CLEARED: 'Cleared' };

/** The cash of the restaurant that a rider still holds, when the server refused to remove the rider because of it. */
export const cashHeld = (e: unknown): number | null => {
  const b = (e as { body?: { reason?: unknown; amount?: unknown } | null } | null)?.body;
  return b?.reason === 'cash_open' && typeof b.amount === 'number' ? b.amount : null;
};
