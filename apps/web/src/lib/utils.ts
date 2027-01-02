import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const CURRENCY = process.env.NEXT_PUBLIC_CURRENCY || 'INR';
const formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: CURRENCY, maximumFractionDigits: 0 });
const formatterDecimal = new Intl.NumberFormat('en-IN', { style: 'currency', currency: CURRENCY });

export function money(amount: number | string | bigint | { toString(): string }, opts: { decimal?: boolean } = {}): string {
  const n = typeof amount === 'number' ? amount : Number(amount.toString());
  return (opts.decimal ? formatterDecimal : formatter).format(isNaN(n) ? 0 : n);
}

export function shortId(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

export function relTime(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  const diff = Date.now() - date.getTime();
  const m = Math.round(diff / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  return `${days}d ago`;
}

export function fmtDate(d: Date | string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  // India time on both server and browser, so a page never changes its dates after loading.
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...opts }).format(date);
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const x = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function clampTwo(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The TEST prefix reaches every screen, ticket, message and the installed rider app without a change there. */
export function genOrderCode(test = false): string {
  return (test ? 'TEST-' : 'ORD-') + Math.random().toString(36).slice(2, 8).toUpperCase();
}
/** An order placed in payment test mode, for the screens and papers that get only the code. Same as `Order.isTest`. */
export const isTestCode = (code: string | null | undefined): boolean => !!code?.startsWith('TEST-');

/**
 * Generate the customer's 4-digit hand-over code shown on the order tracker.
 *
 * Contract:
 *   - Always 4 ASCII digits.
 *   - Range 1000-9999 (no leading zeros, so the rider sees the same number of
 *     digits as the customer regardless of font / kerning).
 *   - Stable for the lifetime of the order — set once at creation, never rotated.
 *
 * The `.padStart(4, '0')` is defensive: today the math already guarantees a
 * 4-digit string, but if the range ever changes (e.g. to 6-digit codes) callers
 * that hard-coded a 4-wide UI won't silently render shorter codes.
 */
export function genDeliveryOtp(): string {
  // P1-5: CSPRNG, not Math.random (predictable). Web Crypto exists in Node 20
  // and browsers, so this module stays client-safe. Rejection sampling keeps
  // the 1000-9999 range uniform.
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / 9000) * 9000;
  let n: number;
  do {
    globalThis.crypto.getRandomValues(buf);
    n = buf[0];
  } while (n >= limit);
  return String(1000 + (n % 9000)).padStart(4, '0');
}

/**
 * Canonicalise a delivery OTP for comparison.
 *
 * Strips every non-digit character (whitespace, hidden BOMs, autofill bullets,
 * dashes that some keyboards insert, NBSPs from copy/paste). Use this on BOTH
 * sides of every OTP equality check so a rider can never fail verification
 * because their keyboard inserted an invisible character or because the stored
 * code had a stray space.
 *
 * Returns '' if `s` is null/undefined/empty after stripping — callers should
 * treat that as a verification failure (don't equate two empty strings).
 */
export function normalizeOtp(s: string | null | undefined): string {
  if (!s) return '';
  return String(s).replace(/\D+/g, '');
}

export const STATUS_LABELS: Record<string, string> = {
  PAYMENT_PENDING: 'Awaiting Payment',
  PAYMENT_FAILED: 'Payment Failed',
  RECEIVED: 'Order Received',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready for Pickup',
  RIDER_ASSIGNED: 'Rider Assigned',
  RIDER_REACHED_RESTAURANT: 'Rider at Restaurant',
  PICKED_UP: 'Picked Up',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  RIDER_REACHED_CUSTOMER: 'Rider at Your Door',
  DELIVERY_OTP_FAILED: 'Delivery Code Failed',
  CUSTOMER_UNREACHABLE: 'Customer Unreachable',
  DELIVERY_FAILED: 'Delivery Failed',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  CANCELLED_BY_CUSTOMER: 'Cancelled by Customer',
  CANCELLED_BY_RESTAURANT: 'Cancelled by Restaurant',
  CANCELLED_BY_ADMIN: 'Cancelled by Support',
  // Cancelling a paid order lands here before anyone has decided on a refund, so do not promise one.
  REFUND_PENDING: 'Refund Under Review',
  REFUND_INITIATED: 'Refund Initiated',
  REFUNDED: 'Refunded'
};

export const STATUS_PROGRESSION = ['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
/** Collected at the counter or eaten there: no rider steps. */
const COUNTER_PROGRESSION = STATUS_PROGRESSION.filter((s) => s !== 'OUT_FOR_DELIVERY');
export const orderSteps = (fulfillmentType?: string | null): readonly string[] =>
  !fulfillmentType || fulfillmentType === 'DELIVERY' ? STATUS_PROGRESSION : COUNTER_PROGRESSION;
const STEP_OF: Record<string, string> = {
  RIDER_ASSIGNED: 'READY', RIDER_REACHED_RESTAURANT: 'READY', PICKED_UP: 'OUT_FOR_DELIVERY',
  RIDER_REACHED_CUSTOMER: 'OUT_FOR_DELIVERY', DELIVERY_OTP_FAILED: 'OUT_FOR_DELIVERY', CUSTOMER_UNREACHABLE: 'OUT_FOR_DELIVERY',
};
/** The progress step a status belongs to: a rider at the door is still on the way. */
export const stepStatus = (status: string): string => STEP_OF[status] ?? status;
/** What the customer reads for a status: a pickup order is collected, not delivered, and a delivery is not theirs to pick up. */
export const customerStatusLabel = (status: string, fulfillmentType?: string | null): string =>
  status === 'DELIVERED' && fulfillmentType === 'PICKUP' ? 'Collected'
  : status === 'DELIVERED' && fulfillmentType === 'DINE_IN' ? 'Served'
  : status === 'READY' && fulfillmentType === 'DINE_IN' ? 'Ready'
  : status === 'READY' && fulfillmentType === 'DELIVERY' ? 'Food ready'
  : STATUS_LABELS[status] ?? status;
export type ActiveStatus = (typeof STATUS_PROGRESSION)[number];
