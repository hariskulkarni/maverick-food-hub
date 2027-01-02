/**
 * The rules and words of the website's system pages (security, app releases, health, observability, Novaryq). Pure:
 * no React, no native code. apps/web/tests/unit/admin-app-people.test.ts compares the two.
 */
/** Tone of lib/theme, written out: importing it would bring React Native's types into the website's type check. */
export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

// ── App releases ────────────────────────────────────────────────────────────
export const APK = 'application/vnd.android.package-archive';
export const MAX_APK = 200 * 1024 * 1024;
export interface ReleaseForm {
  platform: 'ANDROID' | 'IOS'; channel: 'STABLE' | 'BETA'; source: 'upload' | 'link';
  versionName: string; versionCode: string; minSupported: string; notes: string; downloadUrl: string; storeUrl: string; sha256: string; activate: boolean;
}
export const NEW_RELEASE: ReleaseForm = { platform: 'ANDROID', channel: 'STABLE', source: 'upload', versionName: '', versionCode: '', minSupported: '0', notes: '', downloadUrl: '', storeUrl: '', sha256: '', activate: true };
const https = (s: string) => /^https:\/\/[^\s/]+\.[^\s/]+/.test(s.trim());
/** What is still wrong, by field. The server has the last word. */
export function releaseErrors(f: ReleaseForm, hasFile: boolean): Partial<Record<keyof ReleaseForm | 'file', string>> {
  const e: Partial<Record<keyof ReleaseForm | 'file', string>> = {};
  const code = Number(f.versionCode);
  const link = f.platform === 'IOS' || f.source === 'link';
  if (!/^[0-9A-Za-z._+-]{1,40}$/.test(f.versionName.trim())) e.versionName = 'Letters, digits and . _ + - only, for example 1.3.0';
  if (!/^\d+$/.test(f.versionCode) || code < 1 || code > 2_100_000_000) e.versionCode = 'A whole number from 1';
  if (!/^\d*$/.test(f.minSupported)) e.minSupported = 'A whole number, or 0';
  else if (!e.versionCode && Number(f.minSupported) > code) e.minSupported = 'Not higher than the version code of this release';
  if (!link && !hasFile) e.file = 'Choose the APK file';
  if (link && !f.downloadUrl.trim() && !f.storeUrl.trim()) e.downloadUrl = 'A download link or a store link is needed';
  else if (link && f.downloadUrl.trim() && !https(f.downloadUrl)) e.downloadUrl = 'The link must start with https://';
  if (f.storeUrl.trim() && !https(f.storeUrl)) e.storeUrl = 'The link must start with https://';
  if (link && f.sha256.trim() && !/^[a-fA-F0-9]{64}$/.test(f.sha256.trim())) e.sha256 = '64 characters, digits and a to f';
  return e;
}
export function releaseBody(app: 'rider' | 'admin', f: ReleaseForm, uploadToken: string | null) {
  const link = f.platform === 'IOS' || f.source === 'link';
  return {
    app, platform: f.platform, channel: f.channel, versionName: f.versionName.trim(), versionCode: Number(f.versionCode), minSupportedVersionCode: Number(f.minSupported) || 0,
    releaseNotes: f.notes.trim() || null, uploadToken: link ? null : uploadToken, downloadUrl: link && f.downloadUrl.trim() ? f.downloadUrl.trim() : null,
    storeUrl: f.storeUrl.trim() || null, sha256: link && f.sha256.trim() ? f.sha256.trim() : null, activate: f.activate,
  };
}

// ── Numbers ─────────────────────────────────────────────────────────────────
export function bytes(n: number | null | undefined): string {
  if (n == null) return '—';
  if (n < 1) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
/** Seconds as 3 d 4 h, 4 h 5 min or 5 min. */
export function lasted(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d} d ${h} h` : h > 0 ? `${h} h ${m} min` : `${m} min`;
}

// ── Audit log ───────────────────────────────────────────────────────────────
const COMMON_ACTIONS = ['restaurant.approve', 'restaurant.suspend', 'rider.approve', 'order.cancel', 'order.refund', 'coupon.create', 'coupon.update', 'coupon.delete', 'wallet.credit', 'wallet.debit'];
/** The common ones first, but only what the log really holds. */
export const auditActions = (held: string[]) => [...COMMON_ACTIONS.filter((a) => held.includes(a)), ...held.filter((a) => !COMMON_ACTIONS.includes(a))];

// ── Observability ───────────────────────────────────────────────────────────
export type Range = '15m' | '1h' | '24h' | '7d';
export const RANGES: { id: Range; label: string }[] = [{ id: '15m', label: '15 minutes' }, { id: '1h', label: '1 hour' }, { id: '24h', label: '24 hours' }, { id: '7d', label: '7 days' }];
export const MUTES = [{ minutes: 60, label: '1 hour' }, { minutes: 240, label: '4 hours' }, { minutes: 1440, label: '24 hours' }, { minutes: 10080, label: '7 days' }];
/** Every state the server names: its words here and its colour. */
const STATES: Record<string, [string, Tone]> = {
  UP: ['Working', 'success'], OK: ['Good', 'success'], SUCCESS: ['Worked', 'success'], HEALTHY: ['All well', 'success'], SENT: ['Sent', 'success'], RESOLVED: ['Solved', 'success'],
  DEGRADED: ['Partly working', 'warning'], WARNING: ['Warning', 'warning'], RUNNING: ['Running', 'warning'], NEVER: ['Never ran', 'warning'], FAILING: ['Failing', 'warning'],
  DOWN: ['Down', 'danger'], CRITICAL: ['Serious', 'danger'], FAILED: ['Failed', 'danger'], OVERDUE: ['Late', 'danger'], FIRING: ['Active', 'danger'],
  UNKNOWN: ['Not known', 'neutral'], UNSCHEDULED: ['No schedule', 'neutral'],
};
export function stateOf(status: string): { label: string; tone: Tone } {
  const s = STATES[status.toUpperCase()];
  return s ? { label: s[0], tone: s[1] } : { label: status, tone: 'info' };
}
export const pct = (v: number | null | undefined, digits = 1) => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`);
export const ms = (v: number | null | undefined) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
export const count = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('en-IN'));
export const minutes = (m: number | null | undefined) => (m == null ? '—' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`);

// Where the website turns a number yellow or red.
export const errorTone = (rate: number): Tone => (rate >= 0.05 ? 'danger' : rate >= 0.02 ? 'warning' : 'success');
export const routeErrorTone = (rate: number): Tone => (rate >= 0.05 ? 'danger' : rate > 0 ? 'warning' : 'success');
export const slowTone = (p95: number | null | undefined): Tone => ((p95 ?? 0) >= 1500 ? 'warning' : 'neutral');
export const messageTone = (failureRate: number | null, mockOnLive: boolean): Tone => ((failureRate ?? 0) >= 0.2 ? 'danger' : (failureRate ?? 0) > 0 || mockOnLive ? 'warning' : 'neutral');
export const connectionTone = (part: number | null): Tone => ((part ?? 0) >= 0.9 ? 'danger' : (part ?? 0) >= 0.8 ? 'warning' : 'neutral');
export const diskTone = (freePct: number | null | undefined): Tone => (freePct == null ? 'neutral' : freePct <= 7 ? 'danger' : freePct <= 15 ? 'warning' : 'neutral');
export const stuckState = (n: number) => (n === 0 ? 'OK' : n >= 3 ? 'CRITICAL' : 'WARNING');

export interface Mute { key: string; until: string }
/** What silences an alert: a mute of itself, or of its whole rule. */
export const muteOf = (a: { rule: string; ruleKey: string }, mutes: Mute[]) => mutes.find((m) => m.key === a.ruleKey) ?? mutes.find((m) => m.key === a.rule);
