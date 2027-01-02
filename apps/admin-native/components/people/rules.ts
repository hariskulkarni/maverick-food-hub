/**
 * The rules and words of the website's pages for people and access. Pure: no React, no native code.
 * apps/web/tests/unit/admin-app-people.test.ts compares the two.
 */
/** Tone of lib/theme, written out: importing it would bring React Native's types into the website's type check. */
type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

export const ROLE: Record<string, { label: string; tone: Tone }> = {
  CUSTOMER: { label: 'Customer', tone: 'neutral' },
  RIDER: { label: 'Rider', tone: 'success' },
  ADMIN: { label: 'Restaurant admin', tone: 'primary' },
  KITCHEN: { label: 'Kitchen', tone: 'warning' },
  SUPER_ADMIN: { label: 'Super admin', tone: 'danger' },
  ADMIN_ASSIST: { label: 'Admin assist', tone: 'primary' },
  DEVELOPER: { label: 'Developer', tone: 'neutral' },
  QA: { label: 'QA', tone: 'neutral' },
  GUEST: { label: 'Guest', tone: 'neutral' },
};
export const roleLabel = (role: string) => ROLE[role]?.label ?? role;
export const roleTone = (role: string): Tone => ROLE[role]?.tone ?? 'neutral';
/** The roles that sign in with an authenticator. */
export const TOTP_ROLES = ['ADMIN', 'SUPER_ADMIN', 'KITCHEN', 'ADMIN_ASSIST', 'DEVELOPER', 'QA', 'GUEST'];
export const PERIODS = [{ id: 'all', label: 'All time' }, { id: '7d', label: 'Last 7 days' }, { id: '30d', label: 'Last 30 days' }, { id: '90d', label: 'Last 90 days' }];
export const MIN_PASSWORD = 12;
export const MAX_WALLET = 100_000;

export interface PersonState { role: string; suspendedAt?: string | null; deletedAt?: string | null }
/** Paused: a rider who may still sign in. The server marks it with the same moment in both places. */
export const isPaused = (u: PersonState, pausedAt: string | null | undefined) => u.role === 'RIDER' && !!u.suspendedAt && pausedAt === u.suspendedAt;
export function personLook(u: PersonState, paused = false): { label: string; tone: Tone } {
  if (u.deletedAt) return { label: 'Deleted', tone: 'neutral' };
  if (u.suspendedAt) return paused ? { label: 'Paused', tone: 'warning' } : { label: 'Suspended', tone: 'danger' };
  return { label: 'Active', tone: 'success' };
}

/** An amount in rupees as typed; null when it is not one the server takes. */
export function readAmount(text: string, max: number): number | null {
  const s = text.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= max ? n : null;
}
/** An Indian mobile number as typed, with +91; null when it is not one. */
export function readMobile(text: string): string | null {
  const digits = text.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}
export const isEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());

/** One line of a CSV file. A cell that a spreadsheet would run as a formula starts with an apostrophe. */
export const csvLine = (cells: (string | number | null | undefined)[]) =>
  cells.map((v) => {
    const raw = String(v ?? '');
    const s = typeof v !== 'number' && /^[=+\-@\t\r]/.test(raw) && !/^-?\d+(\.\d+)?$/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',');
