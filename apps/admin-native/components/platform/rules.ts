/**
 * The rules and words of the website's /platform pages (live-ops, orders, approvals, restaurants), for the app's
 * screens. Pure: no React, no native code. apps/web/tests/unit/admin-app-platform.test.ts compares the two.
 */
/** Tone of lib/theme, written out: importing it would bring React Native's types into the website's type check. */
type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

// ── Alerts of live operations ───────────────────────────────────────────────
export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export interface Alert {
  id: string; orderId: string; type: string; severity: Severity; status: 'OPEN' | 'ACKNOWLEDGED'; message: string; createdAt: string;
  order: {
    id: string; code: string; status: string;
    customer: { name: string | null; phone: string | null };
    branch: { name: string; restaurant: { id: string; name: string } };
    assignment?: { rider?: { id: string; user: { name: string | null; phone: string | null; suspendedAt?: string | null } | null } | null } | null;
  };
}
export const SEVERITY: Record<Severity, { label: string; tone: Tone; rank: number }> = {
  CRITICAL: { label: 'Critical', tone: 'danger', rank: 0 }, HIGH: { label: 'High', tone: 'warning', rank: 1 },
  MEDIUM: { label: 'Medium', tone: 'info', rank: 2 }, LOW: { label: 'Low', tone: 'neutral', rank: 3 },
};
const ALERT_LABEL: Record<string, string> = {
  ORDER_NOT_ACCEPTED: 'Order not accepted', KITCHEN_DELAY: 'Kitchen delay', NO_RIDER_AVAILABLE: 'No rider available', RIDER_NOT_MOVING: 'Rider not moving',
  RIDER_STATIONARY: 'Rider stationary', CUSTOMER_UNREACHABLE: 'Customer unreachable', DELIVERY_CODE_LOCKED: 'Delivery code locked',
  PAYMENT_WEBHOOK_DELAY: 'Payment not confirmed', COD_NOT_RECONCILED: 'Cash not settled', POS_VOIDED: 'Voided in POS (Novaryq)', ROUTE_DEVIATION: 'Off route',
  ETA_BREACH: 'Running late', LONG_WAIT_AT_RESTAURANT: 'Long wait at restaurant', SIGNAL_LOST: 'Signal lost',
};
export const isSuspended = (a: Alert) => !!a.order.assignment?.rider?.user?.suspendedAt;
export const alertLabel = (a: Alert) => (isSuspended(a) && a.type === 'RIDER_NOT_MOVING' ? 'Rider suspended' : ALERT_LABEL[a.type] ?? a.type);
/** The worst first, then the longest waiting. */
export const sortAlerts = (list: Alert[]) =>
  [...list].sort((a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank || Date.parse(a.createdAt) - Date.parse(b.createdAt));

// ── The order list ──────────────────────────────────────────────────────────
export interface OrderFilters { status: string; payment: string; type: string; day: string; restaurantId: string }
export const ALL_ORDERS: OrderFilters = { status: '', payment: '', type: '', day: '30d', restaurantId: '' };
export const ORDER_STATUSES = ['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PAYMENT_PENDING', 'PAYMENT_FAILED', 'CANCELLED', 'REFUNDED'];
export const ORDER_PAYMENTS = [{ id: '', label: 'All' }, { id: 'RAZORPAY', label: 'Razorpay' }, { id: 'PHONEPE', label: 'PhonePe' }, { id: 'COD', label: 'Cash' }, { id: 'WALLET', label: 'Wallet' }];
export const ORDER_DAYS = [{ id: 'today', label: 'Today' }, { id: 'yesterday', label: 'Yesterday' }, { id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }, { id: '90d', label: '90 days' }, { id: 'all', label: 'All time' }];
/** The address of a list. A single day goes as `day`, a longer time as `period`. */
export function ordersPath(f: OrderFilters, q: string, take: number): string {
  const sp = new URLSearchParams({ take: String(take) });
  if (q.trim()) sp.set('q', q.trim());
  for (const k of ['status', 'payment', 'type', 'restaurantId'] as const) if (f[k]) sp.set(k, f[k]);
  sp.set(f.day === 'today' || f.day === 'yesterday' || /^\d{4}-/.test(f.day) ? 'day' : 'period', f.day);
  return `/api/app/admin/platform/orders?${sp}`;
}
/** A day typed as 31/12/2026, 31-12-26 or 31.12.2026, as 2026-12-31; null when it is not a day. */
export function readDay(text: string): string | null {
  const m = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2}|\d{4})$/.exec(text.trim());
  if (!m) return null;
  const key = `${m[3]!.length === 2 ? '20' : ''}${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const d = new Date(`${key}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(key) ? key : null;
}

// ── Closing and refunding an order ──────────────────────────────────────────
export const isClosed = (status: string) => /^(DELIVERED|CANCELLED|REFUND)/.test(status);
/** Where the food is made and may have reached the customer. */
export const canMarkDelivered = (status: string) => ['READY', 'OUT_FOR_DELIVERY', 'RIDER_REACHED_CUSTOMER', 'DELIVERY_OTP_FAILED', 'CUSTOMER_UNREACHABLE'].includes(status);
export const cancelResult = (refund?: string) =>
  refund === 'STARTED' ? 'Cancelled. The refund has started.' : refund === 'REVIEW' ? 'Cancelled. The refund was not sent by itself: send it below.' : 'Cancelled. No payment to refund.';

export type Destination = 'WALLET' | 'ORIGINAL_PAYMENT';
export function resultText(status: string, destination: Destination, amount: string, note?: string): string {
  if (note) return note;
  if (status === 'COMPLETED') return destination === 'WALLET' ? `${amount} is in the customer's wallet.` : `${amount} was returned to the original payment method.`;
  if (status === 'FAILED') return `The gateway refused this refund of ${amount}. No money was returned.`;
  return `${amount} was sent to the payment gateway. It is not final yet. This page shows Refunded once the gateway confirms.`;
}
/** Rupees with at most two decimals, above zero and not above `max`; null when it is not such an amount. */
export function readAmount(text: string, max: number): number | null {
  const t = text.trim();
  const n = Number(t);
  return /^\d+(\.\d{1,2})?$/.test(t) && n > 0 && n <= max ? n : null;
}
export const refundState = (status: string, manual: boolean): { label: string; tone: Tone } =>
  status === 'COMPLETED' ? { label: 'Refunded', tone: 'success' }
  : status === 'FAILED' ? { label: 'Failed, no money returned', tone: 'danger' }
  : { label: manual ? 'Waiting for the bank refund' : 'Sent, waiting for confirmation', tone: 'warning' };

// ── Approvals ───────────────────────────────────────────────────────────────
export const DAY_MS = 86_400_000;
/** The server answers a refused decision with a code. */
export const decisionError = (code: unknown): string | null =>
  code === 'not_pending' ? 'Somebody has already decided this request.'
  : code === 'not_found' ? 'This request or its restaurant no longer exists.'
  : code === 'unknown_action' ? 'This kind of request can no longer be approved. You can reject it.' : null;

// ── Restaurants ─────────────────────────────────────────────────────────────
export interface RestaurantState { status: string; approvedAt: string | null; deletedAt?: string | null }
/** Approved by Flavrly, but Go live has not been pressed yet. */
export const waitingToGoLive = (r: RestaurantState) => r.status === 'PENDING' && !!r.approvedAt;
/** Flavrly has not approved it, or said no. */
export const notApproved = (r: RestaurantState) => r.status === 'REJECTED' || (r.status === 'PENDING' && !r.approvedAt);
export function restaurantLook(r: RestaurantState): { label: string; tone: Tone } {
  if (r.deletedAt) return { label: 'Archived', tone: 'neutral' };
  if (waitingToGoLive(r)) return { label: 'Approved, not live', tone: 'info' };
  return ({ PENDING: { label: 'Waiting for approval', tone: 'warning' }, ACTIVE: { label: 'Active', tone: 'success' }, SUSPENDED: { label: 'Suspended', tone: 'danger' }, REJECTED: { label: 'Rejected', tone: 'neutral' } } as const)[r.status as 'ACTIVE'] ?? { label: r.status, tone: 'neutral' };
}
export type RestaurantAction = 'approve' | 'goLive' | 'reject' | 'reactivate' | 'restore' | 'suspend' | 'archive';
/** What the website's Lifecycle panel offers. `manage` is restaurants:write; `request` asks a super admin. */
export function restaurantActions(r: RestaurantState, { manage, request }: { manage: boolean; request: boolean }): RestaurantAction[] {
  if (!manage && !request) return [];
  if (r.deletedAt) return manage ? ['restore'] : [];
  const out: RestaurantAction[] = [];
  if (manage && notApproved(r)) out.push('approve');
  if (manage && waitingToGoLive(r)) out.push('goLive');
  if (manage && r.status === 'SUSPENDED') out.push('reactivate');
  if (manage && r.status === 'PENDING') out.push('reject');
  if (r.status === 'ACTIVE') out.push('suspend');
  out.push('archive');
  return out;
}
interface Outcome { to: string; sent: boolean; error?: string }
export interface OwnerNotice { email: Outcome | null; sms: Outcome | null }
/** What really reached the owner, so the team knows when to phone them. */
export function ownerNoticeText(n: OwnerNotice): { reached: boolean; text: string } {
  const line = (name: string, o: Outcome | null) => (!o ? `${name}: none on file.` : o.sent ? `${name} sent to ${o.to}.` : `${name} to ${o.to} NOT sent (${o.error ?? 'unknown error'}).`);
  return { reached: !!(n.email?.sent || n.sms?.sent), text: `${line('Email', n.email)} ${line('SMS', n.sms)}` };
}

// ── Dashboard ───────────────────────────────────────────────────────────────
export const STATUS_MIX: Record<string, { label: string; tone: Tone }> = {
  RECEIVED: { label: 'Placed', tone: 'warning' }, ACCEPTED: { label: 'Accepted', tone: 'primary' }, PREPARING: { label: 'Cooking', tone: 'warning' }, READY: { label: 'Ready', tone: 'warning' },
  OUT_FOR_DELIVERY: { label: 'On the way', tone: 'primary' }, DELIVERED: { label: 'Delivered', tone: 'success' }, CANCELLED: { label: 'Cancelled', tone: 'danger' },
  REFUND_INITIATED: { label: 'Refunding', tone: 'danger' }, REFUNDED: { label: 'Refunded', tone: 'danger' }, RIDER_REACHED_CUSTOMER: { label: 'Rider at the door', tone: 'warning' },
};
/** Against the seven days before. Within one percent it reads as the same. */
export const trend = (pct: number): { text: string; tone: Tone; icon: 'trending-up' | 'trending-down' | 'remove' } =>
  pct > 1 ? { text: `+${pct.toFixed(1)}%`, tone: 'success', icon: 'trending-up' } : pct < -1 ? { text: `${pct.toFixed(1)}%`, tone: 'danger', icon: 'trending-down' } : { text: 'Same as last week', tone: 'neutral', icon: 'remove' };
