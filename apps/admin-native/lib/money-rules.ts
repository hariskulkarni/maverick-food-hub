/**
 * The rules and words of the website's money pages (/platform/payouts, settlements, cod, rider-payouts, payment-gateways,
 * youpi), for the app's screens. Pure: no React, no native code. apps/web/tests/unit/admin-app-money.test.ts compares the two.
 */
import { dayClock } from './format';

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
type Look = [label: string, tone: Tone];

// ── Amounts ─────────────────────────────────────────────────────────────────
/** Always with paise, as the website shows money that somebody has to pay. */
export const rupees = (v: number | string) => `${Number(v) < 0 ? '-' : ''}₹${Math.abs(Number(v)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const paise = (p: number | null | undefined) => (p == null ? '—' : rupees(p / 100));
/** "250.00" or "₹1,234.5" as integer paise, or null. Exact string arithmetic, no floats. */
export function rupeesToPaise(input: string): number | null {
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(input.replace(/₹|,|\s/g, ''));
  if (!m) return null;
  const p = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return p > 0 ? p : null;
}
export const paiseToRupees = (p: number | null | undefined) => (p == null ? '' : `${Math.floor(p / 100)}.${String(p % 100).padStart(2, '0')}`);
/** The amount of a Razorpay test payment: ₹1 to ₹10,000. */
export function testPaise(v: string): number | null {
  const p = /^\d{1,5}(\.\d{1,2})?$/.test(v.trim()) ? Math.round(Number(v) * 100) : 0;
  return p >= 100 && p <= 1_000_000 ? p : null;
}
/** Rupees from 0 with at most two decimals, or null. */
export const readRupees = (v: string): number | null => (/^\d+(\.\d{1,2})?$/.test(v.trim()) ? Number(v) : null);

// ── Rider withdrawals ───────────────────────────────────────────────────────
export interface PayoutRow {
  id: string; riderId: string; amount: number; status: string; method: string; upiId: string | null; reference: string | null; note: string | null;
  requestedAt: string; processedAt: string | null; late: boolean; rider: { name: string | null; phone: string | null };
}
export interface FailedTrip { id: string; code: string; rider: string; amount: number; why: string }
export interface RiderPayouts { rows: PayoutRow[]; kpi: { requested: number; requestedCount: number; paid: number; failed: number }; trips: FailedTrip[] }
export const PAYOUT: Record<string, Look> = { REQUESTED: ['Requested', 'warning'], PROCESSING: ['Processing', 'info'], PAID: ['Paid', 'success'], FAILED: ['Failed', 'danger'] };
export const payoutOpen = (status: string) => status === 'REQUESTED' || status === 'PROCESSING';
export const isUtr = (v: string) => /^[A-Za-z0-9]{12,22}$/.test(v.trim());

// ── Cash on delivery ────────────────────────────────────────────────────────
export interface CodRow {
  id: string; orderId: string; riderId: string; code: string; total: number; due: number; collected: number | null; status: string; notes: string | null;
  createdAt: string; collectedAt: string | null; reconciledAt: string | null; rider: string | null; phone: string | null;
}
export interface CodBook { kpi: { pending: number; collectedToday: number; mismatches: number }; riders: { id: string; name: string | null; phone: string | null }[]; rows: CodRow[] }
export const COD: Record<string, Look> = {
  PENDING_COLLECTION: ['Pending', 'warning'], COLLECTED: ['Collected', 'success'], PARTIAL_COLLECTED: ['Partial', 'warning'], MISMATCH: ['Mismatch', 'danger'],
  DEPOSIT_PENDING: ['Deposit pending', 'info'], RECONCILED: ['Reconciled', 'success'], WAIVED: ['Waived', 'neutral'],
};
export const codSettled = (status: string) => status === 'RECONCILED' || status === 'WAIVED';
export type CodAction = 'mark-collected' | 'mark-mismatch' | 'reconcile' | 'waive';
export const codActions = (status: string): CodAction[] =>
  codSettled(status) ? [] : ['reconcile', 'mark-collected', 'mark-mismatch', ...(status === 'PENDING_COLLECTION' ? [] : ['waive' as const])];
/** Waiving is giving the money up: the filled-in amount was not collected, so it is not sent. */
export const codBody = (action: CodAction, amount: number | null, notes: string) =>
  ({ notes: notes.trim() || undefined, ...(action !== 'waive' && amount !== null ? { amount } : {}) });
/** `from` and `to` are days of India, like 2027-01-01. */
export const codMatches = (r: CodRow, f: { status: string; riderId: string; from: string; to: string }) =>
  (!f.status || r.status === f.status) && (!f.riderId || r.riderId === f.riderId)
  && (!f.from || Date.parse(r.createdAt) >= Date.parse(`${f.from}T00:00:00+05:30`)) && (!f.to || Date.parse(r.createdAt) < Date.parse(`${f.to}T00:00:00+05:30`) + 86_400_000);

/** The same protection as the website's files: a text that a spreadsheet would run as a formula is shown as text. */
export function csvCell(v: string | number | null): string {
  if (v === null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const codCsv = (rows: CodRow[]) => [
  ['Order code', 'Rider', 'Phone', 'Amount due', 'Collected', 'Status', 'Created at', 'Collected at', 'Reconciled at', 'Notes'],
  ...rows.map((r) => [r.code, r.rider ?? '', r.phone ?? '', r.due, r.collected, COD[r.status]?.[0] ?? r.status, dayClock(r.createdAt), r.collectedAt && dayClock(r.collectedAt), r.reconciledAt && dayClock(r.reconciledAt), (r.notes ?? '').replace(/\n/g, ' ')]),
].map((line) => line.map(csvCell).join(',')).join('\n');

// ── Rider pay rules ─────────────────────────────────────────────────────────
export const RULE_DEFAULTS = {
  baseAmount: 30, perKmAmount: 5, firstKmIncluded: 1, longDistanceThresholdKm: 5, longDistanceBonusPerKm: 0, perMinuteAmount: 0,
  lunchPeakStartMin: 720, lunchPeakEndMin: 870, lunchPeakBonus: 10, dinnerPeakStartMin: 1140, dinnerPeakEndMin: 1380, dinnerPeakBonus: 10,
  lateNightStartMin: 1320, lateNightBonus: 0, weekendBonus: 0, rainBonus: 15, codHandlingFee: 0, orderValueSharePct: 0,
  dailyTripBonusThreshold: 0, dailyTripBonusAmount: 0, weeklyTripBonusThreshold: 0, weeklyTripBonusAmount: 0, ratingBonusThreshold: 0, ratingBonusAmount: 0,
  waitTimeStartMin: 10, waitTimePerMin: 1, cancellationPayPct: 50, minimumPerDelivery: 0, maxPerDelivery: 0,
};
export type RuleKey = keyof typeof RULE_DEFAULTS;
interface RuleField { key: RuleKey; label: string; unit?: string; hint?: string; clock?: true }
export const RULE_SECTIONS: { id: string; title: string; sub: string; fields: RuleField[] }[] = [
  { id: 'base', title: 'Base pay and distance', sub: 'A fixed amount for each trip and pay per km. Distance is a straight line from the branch to the customer.', fields: [
    { key: 'baseAmount', label: 'Base pay per delivery', unit: '₹' }, { key: 'firstKmIncluded', label: 'First km included', unit: 'km', hint: 'Pay per km starts after this.' },
    { key: 'perKmAmount', label: 'Pay per km after that', unit: '₹' }, { key: 'longDistanceThresholdKm', label: 'Long distance starts at', unit: 'km', hint: 'Beyond this, the bonus is added.' },
    { key: 'longDistanceBonusPerKm', label: 'Long distance bonus per km', unit: '₹', hint: 'On top of the normal pay per km.' },
    { key: 'perMinuteAmount', label: 'Pay per minute on the road', unit: '₹', hint: 'Pickup to drop, up to 3 hours. Added at delivery.' }] },
  { id: 'time', title: 'Time of day and weekend', sub: 'Lunch, dinner, late night and weekend bonuses.', fields: [
    { key: 'lunchPeakStartMin', label: 'Lunch peak starts', clock: true }, { key: 'lunchPeakEndMin', label: 'Lunch peak ends', clock: true }, { key: 'lunchPeakBonus', label: 'Lunch bonus', unit: '₹' },
    { key: 'dinnerPeakStartMin', label: 'Dinner peak starts', clock: true }, { key: 'dinnerPeakEndMin', label: 'Dinner peak ends', clock: true }, { key: 'dinnerPeakBonus', label: 'Dinner bonus', unit: '₹' },
    { key: 'lateNightStartMin', label: 'Late night starts', clock: true, hint: 'Until 05:00.' }, { key: 'lateNightBonus', label: 'Late night bonus', unit: '₹' },
    { key: 'weekendBonus', label: 'Weekend bonus per delivery', unit: '₹', hint: 'Saturday and Sunday.' }] },
  { id: 'conditions', title: 'Rain, cash and order value', sub: 'Extra pay that depends on the order.', fields: [
    { key: 'rainBonus', label: 'Rain bonus', unit: '₹', hint: 'Paid while Rain mode is on in Rider settings.' }, { key: 'codHandlingFee', label: 'Cash handling fee', unit: '₹', hint: 'Paid extra when the customer pays in cash.' },
    { key: 'orderValueSharePct', label: 'Share of the order value', unit: '%', hint: 'Part of the order subtotal that is added to the pay.' }] },
  { id: 'perf', title: 'Milestones and rating', sub: 'Daily and weekly milestones, and a bonus for a good rating.', fields: [
    { key: 'dailyTripBonusThreshold', label: 'Daily milestone after', unit: 'trips' }, { key: 'dailyTripBonusAmount', label: 'Daily milestone bonus, once', unit: '₹' },
    { key: 'weeklyTripBonusThreshold', label: 'Weekly milestone after', unit: 'trips' }, { key: 'weeklyTripBonusAmount', label: 'Weekly milestone bonus, once', unit: '₹' },
    { key: 'ratingBonusThreshold', label: 'Lowest average rating for the bonus', hint: '0 = off. Needs at least one customer rating.' }, { key: 'ratingBonusAmount', label: 'Rating bonus per delivery', unit: '₹' }] },
  { id: 'wait', title: 'Waiting and cancellation', sub: 'Pay for waiting, and for trips that are cancelled after pickup.', fields: [
    { key: 'waitTimeStartMin', label: 'Waiting pay starts after', unit: 'min', hint: 'Counted from arrival by GPS, up to 3 hours.' }, { key: 'waitTimePerMin', label: 'Pay per minute of waiting', unit: '₹' },
    { key: 'cancellationPayPct', label: 'Cancellation pay, part of the base pay', unit: '%', hint: 'Paid if the order is cancelled after pickup. A failed delivery is not paid.' }] },
  { id: 'caps', title: 'Lowest and highest pay', sub: 'For one trip. Milestones are paid on top.', fields: [
    { key: 'minimumPerDelivery', label: 'Minimum per delivery', unit: '₹', hint: '0 = no minimum.' }, { key: 'maxPerDelivery', label: 'Maximum per delivery', unit: '₹', hint: '0 = no maximum.' }] },
];
/** "Rain v3" becomes the next free number of that name, for example "Rain v5" when v4 exists. */
export function nextVersionName(name: string, existing: string[]): string {
  const split = (n: string) => { const m = /^(.*?)\s*v?(\d+)$/.exec(n.trim()); return m ? { base: m[1]!, no: Number(m[2]) } : { base: n.trim(), no: 1 }; };
  const { base } = split(name);
  return `${base} v${Math.max(...[name, ...existing].map(split).filter((x) => x.base === base).map((x) => x.no)) + 1}`.trim();
}
export const minutesToTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** "7:30", "19.30" or "1930" as minutes of the day, or null. */
export function timeToMinutes(v: string): number | null {
  const m = /^(\d{1,2})[:. ]?(\d{2})$/.exec(v.trim());
  const min = m && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : Infinity;
  return min <= 1440 ? min : null; // the server keeps the end of the day as 24:00
}
export const SCENARIOS = [
  { label: 'Typical lunch · 3 km · ₹400 · UPI', distanceKm: 3, hour: 13, minute: 30, dayOfWeek: 3, subtotal: 400, paymentMethod: 'RAZORPAY' },
  { label: 'Rainy dinner · 6 km · ₹650 · COD', distanceKm: 6, hour: 20, minute: 0, dayOfWeek: 3, subtotal: 650, paymentMethod: 'COD', rainActive: true },
  { label: 'Sunday brunch · 4 km · ₹500', distanceKm: 4, hour: 11, minute: 30, dayOfWeek: 0, subtotal: 500, paymentMethod: 'RAZORPAY' },
  { label: 'Late-night · 8 km · ₹350', distanceKm: 8, hour: 23, minute: 30, dayOfWeek: 5, subtotal: 350, paymentMethod: 'COD', activeMinutes: 24 },
];
export interface Breakdown {
  payout: number; subtotal: number; distanceKm: number; applied: { floor: number; ceiling: number };
  baseAmount: number; perKmAmount: number; longDistanceAmount: number; perMinuteAmount: number; peakBonus: number; lateNightBonus: number; weekendBonus: number; rainBonus: number;
  codFee: number; orderShare: number; ratingBonus: number; dailyMilestoneBonus: number; weeklyMilestoneBonus: number; waitTimeAmount: number; cancellationAdj: number;
}
export const breakdownParts = (b: Breakdown) => ([
  ['Base', b.baseAmount], [`Distance (${b.distanceKm} km)`, b.perKmAmount + b.longDistanceAmount], ['Per minute', b.perMinuteAmount], ['Peak', b.peakBonus], ['Late night', b.lateNightBonus],
  ['Weekend', b.weekendBonus], ['Rain', b.rainBonus], ['Cash fee', b.codFee], ['Order share', b.orderShare], ['Rating bonus', b.ratingBonus], ['Daily milestone', b.dailyMilestoneBonus],
  ['Weekly milestone', b.weeklyMilestoneBonus], ['Waiting', b.waitTimeAmount], ['Cancellation', b.cancellationAdj],
] as [string, number][]).filter(([, v]) => v !== 0);
export interface Rule extends Record<RuleKey, number | string> { id: string; name: string; notes: string | null; effectiveFrom: string; effectiveTo: string | null; isActive: boolean }
export const ruleLook = (r: Rule, activeId: string | undefined, now = Date.now()): Look =>
  r.id === activeId ? ['Active', 'success'] : !r.isActive || (r.effectiveTo && Date.parse(r.effectiveTo) <= now) ? ['Retired', 'neutral'] : Date.parse(r.effectiveFrom) > now ? ['Scheduled', 'warning'] : ['Paused', 'neutral'];

// ── Settlements ─────────────────────────────────────────────────────────────
export interface SettlementLine {
  orderId: string; code: string; date: string; status: string; delivered: boolean; paymentMethod: string; discountConstruct: string; subtotal: number; packaging: number; delivery: number;
  discountPromo: number; discountBonus: number; gstCollected: number; refunded: number; netOrderValue: number; commission: number; paymentFee: number; gstOnFee: number; tcs: number; tds: number;
  netDeductions: number; netAdditions: number; payout: number; settlementMode: string; collectedByMerchant: number; needsCheck: boolean; cashPending: boolean; payoutHeld: number;
}
export interface SettlementReport {
  restaurant: { name: string; gstin: string | null; pan: string | null; settlementCycle: string; commissionPct: number };
  taxes: { tcsPct: number; tdsPct: number }; period: { from: string; to: string };
  summary: { deliveredOrders: number; cancelledOrders: number; netOrderValue: number; netDeductions: number; netAdditions: number; netPayout: number; directToMerchantOrders: number; collectedByMerchant: number; commissionReceivable: number; needsCheckOrders: number; cashPendingOrders: number };
  payoutBreakup: { sno: string; particular: string; delivered: number; cancelled: number; total: number }[];
  lines: SettlementLine[];
  discountsSummary: { construct: string; orders: number; subtotal: number; discountGiven: number; effectivePct: number }[];
  tax: { component: string; rate: string; total: number }[];
}
export const collectedBy = (l: SettlementLine) => (l.needsCheck ? 'Check first' : !l.delivered ? '—' : l.settlementMode === 'DIRECT_TO_MERCHANT' ? 'Restaurant' : 'Flavrly');
export const heldBack = (lines: SettlementLine[]) => lines.reduce((n, l) => n + l.payoutHeld, 0);
export const lineParts = (l: SettlementLine): [string, number][] => [
  ['Subtotal', l.subtotal], ['Packaging', l.packaging], ['Delivery', l.delivery], ['Promo', l.discountPromo], ['Bonus', l.discountBonus], ['GST', l.gstCollected], ['Refunds', l.refunded], ['Net order value (A)', l.netOrderValue],
  ['Commission', l.commission], ['Payment fee', l.paymentFee], ['GST on fees', l.gstOnFee], ['TCS', l.tcs], ['TDS', l.tds], ['Net deductions (C)', l.netDeductions], ['Paid by Flavrly (D)', l.netAdditions],
  ['Restaurant has it already (F)', l.collectedByMerchant], ['Settlement (E)', l.payout],
];

// ── Razorpay ────────────────────────────────────────────────────────────────
export type RzpTab = 'payments' | 'refunds' | 'disputes' | 'settlements';
/** One row of any of the four lists; each list fills its own part. */
export interface RzpRow {
  id: string; orderId?: string | null; orderCode?: string | null; restaurantName: string; status: string; amountPaise: number; createdAt?: string; error?: string | null;
  extra?: boolean; feePaise?: number | null; refundedPaise?: number; gatewayPaymentId?: string | null; settlementUtr?: string | null;
  gatewayRefundId?: string | null; arn?: string | null; canRetry?: boolean;
  phase?: string; reasonCode?: string | null; respondBy?: string | null; feesPaise?: number; taxPaise?: number; utr?: string | null;
}
export const RZP_STATUS: Record<RzpTab, Record<string, Look>> = {
  payments: { CAPTURED: ['Paid', 'success'], PENDING: ['Waiting for payment', 'neutral'], AUTHORIZED: ['Approved, not collected yet', 'warning'], FAILED: ['Failed', 'danger'], REFUNDED: ['Refunded', 'neutral'] },
  refunds: { PENDING: ['Sent, waiting for confirmation', 'warning'], COMPLETED: ['Refunded', 'success'], FAILED: ['Failed', 'danger'] },
  disputes: { open: ['Needs an answer', 'danger'], under_review: ['Bank is reviewing', 'warning'], won: ['Won', 'success'], lost: ['Lost', 'danger'], closed: ['Closed', 'neutral'] },
  settlements: { created: ['Being prepared', 'neutral'], processed: ['Sent to bank', 'success'], failed: ['Failed', 'danger'] },
};
export const RZP_FILTERS: Record<RzpTab, Record<string, string>> = {
  payments: { EXTRA: 'Extra payments to send back', WRONG_AMOUNT: 'Wrong amount taken', CASH_TOO: 'Paid in cash and online' }, refunds: { OWED: 'Failed and still owed' }, disputes: {}, settlements: {},
};
export const RZP_EMPTY: Record<RzpTab, string> = {
  payments: 'No Razorpay payments yet. They appear here as soon as a customer starts paying.', refunds: 'No refunds sent through Razorpay yet.',
  disputes: 'No disputes. A dispute is when a customer asks their bank to take a payment back.', settlements: 'No settlements yet. Razorpay sends money to the bank in batches, and each batch is listed here.',
};
export function rzpLook(tab: RzpTab, r: RzpRow): Look {
  // A second payment on a paid order is stored as AUTHORIZED, but the money was collected.
  const key = tab === 'payments' ? (r.extra && r.status === 'AUTHORIZED' ? 'CAPTURED' : r.status) : tab === 'refunds' ? r.status : r.status.toLowerCase();
  return RZP_STATUS[tab][key] ?? [r.status.replace(/_/g, ' '), 'neutral'];
}
export const rzpAction = (tab: RzpTab, r: RzpRow): 'recheck' | 'retry' | null =>
  tab === 'payments' ? (['PENDING', 'AUTHORIZED', 'FAILED'].includes(r.status) ? 'recheck' : null)
  : tab === 'refunds' && r.status !== 'COMPLETED' ? (r.canRetry ? 'retry' : 'recheck') : null;
export function recheckMessage(result: string): string {
  switch (result) {
    case 'CAPTURED': return 'Razorpay confirms this payment was made.';
    case 'UNPAID': return 'Razorpay confirms no money was taken.';
    case 'COMPLETED': return 'Razorpay confirms this refund was made.';
    case 'FAILED': return 'Razorpay says this refund failed.';
    case 'PENDING': return 'Razorpay is still working on it. Nothing changed.';
    default: return 'Razorpay did not give a clear answer. Nothing changed. Try again later.';
  }
}
export function deadline(respondBy: string | null | undefined, now = Date.now()): { text: string; urgent: boolean } {
  if (!respondBy) return { text: 'No deadline given', urgent: false };
  const hours = (Date.parse(respondBy) - now) / 3_600_000;
  const left = hours < 0 ? 'deadline passed' : hours < 1 ? 'less than 1 hour left' : hours < 48 ? `${Math.floor(hours)} ${Math.floor(hours) === 1 ? 'hour' : 'hours'} left` : `${Math.floor(hours / 24)} days left`;
  return { text: `${dayClock(respondBy)} (${left})`, urgent: hours < 72 };
}
export interface RzpAttention { openDisputes: number; nextDisputeDeadline: string | null; failedRefunds: number; extraCaptures: number; amountMismatches: number; paidCashToo: number; deadLetteredEvents: number }
export const attentionItems = (a: RzpAttention): { n: number; title: string; detail: string; go?: [RzpTab, string] }[] => [
  { n: a.openDisputes, title: 'Disputes to answer', detail: a.nextDisputeDeadline ? `Next deadline: ${deadline(a.nextDisputeDeadline).text}` : 'Answer in the Razorpay Dashboard', go: ['disputes', 'open'] as [RzpTab, string] },
  { n: a.failedRefunds, title: 'Refunds that failed', detail: 'The customer has not received this money', go: ['refunds', 'OWED'] as [RzpTab, string] },
  { n: a.extraCaptures, title: 'Extra payments', detail: 'Paid twice, or paid after cancelling. This money must go back.', go: ['payments', 'EXTRA'] as [RzpTab, string] },
  { n: a.amountMismatches, title: 'Wrong amount taken', detail: 'Razorpay took money that does not match the order, so the order is not paid. Open the payment in the Razorpay Dashboard and refund it there, then press Recheck.', go: ['payments', 'WRONG_AMOUNT'] as [RzpTab, string] },
  { n: a.paidCashToo, title: 'Paid in cash and online', detail: 'The rider took cash and the customer also paid online. Ask the rider and the customer, then return one of the two payments.', go: ['payments', 'CASH_TOO'] as [RzpTab, string] },
  { n: a.deadLetteredEvents, title: 'Razorpay messages not processed', detail: 'We gave up after several tries. Recheck recent payments and refunds below, then look at System health.' },
].filter((i) => i.n > 0);

export interface RzpSetup {
  connection: string; owner: { id: string; name: string } | null; inherited: boolean; activeGateway: string | null; site: 'live' | 'demo'; mode: 'test' | 'live' | null; keyIdMasked: string | null;
  webhookUrl: string | null; webhookSecretSet: boolean; webhookEvents: string[]; lastWebhookAt: string | null; lastError: string | null; acceptingPayments: boolean; blockers: { code: string; message: string }[]; openPayments: number;
}
export const hasOwnKeys = (s: RzpSetup) => s.connection === 'CONNECTED' && !s.inherited;
/** An inherited status carries the parent's address; this restaurant's own one ends in its own id. */
export const ownWebhookUrl = (s: RzpSetup, restaurantId: string) => (s.webhookUrl && s.inherited ? s.webhookUrl.replace(/[^/]+$/, restaurantId) : s.webhookUrl);
export function readiness(s: RzpSetup): { ok: boolean; text: string }[] {
  const working = s.connection === 'CONNECTED';
  const whose = s.inherited ? `the keys of ${s.owner?.name ?? 'the parent brand'}` : 'the saved keys';
  return [
    { ok: working, text: s.connection === 'DISCONNECTED' ? 'No keys saved' : !working ? `Razorpay does not accept ${whose}` : s.inherited ? `Uses ${whose}` : 'Keys work' },
    { ok: s.webhookSecretSet, text: s.webhookSecretSet ? 'Webhook secret saved' : 'Webhook secret missing' },
    { ok: !!s.lastWebhookAt, text: s.lastWebhookAt ? `Last message from Razorpay: ${dayClock(s.lastWebhookAt)}` : 'No message from Razorpay yet. One arrives after your first payment.' },
    { ok: s.mode === (s.site === 'demo' ? 'test' : 'live'), text: s.mode === 'live' ? 'Live keys: real payments' : s.mode === 'test' ? 'Test keys: no real money' : 'No mode yet' },
    { ok: s.acceptingPayments, text: s.acceptingPayments ? 'Customers can pay through Razorpay' : 'Customers cannot pay through Razorpay yet' },
  ];
}
export const setupHeadline = (s: RzpSetup) =>
  s.acceptingPayments ? (s.mode === 'test' ? 'Razorpay is working in Test Mode' : 'Customers can pay with Razorpay')
  : s.connection === 'FAILED' ? 'Your Razorpay connection stopped working' : s.connection === 'CONNECTED' ? 'Razorpay is connected, but not taking payments' : 'Razorpay is not connected yet';
export const isKeyId = (v: string) => /^rzp_(test|live)_\w+$/.test(v.trim());
export function disconnectWarning(openPayments: number): string {
  if (openPayments === 0) return 'No payments are open right now.';
  return `${openPayments === 1 ? '1 payment is' : `${openPayments} payments are`} still open. A customer may be paying right now. It is safer to wait until this reaches zero.`;
}
export interface TestPayment { id: string; kind: 'CHECKOUT' | 'LINK'; status: string; amountPaise: number; refundedPaise: number; refundStatus: string | null; gatewayPaymentId: string | null; linkUrl: string | null; createdAt: string }
export interface TestStatus { keyIdMasked: string | null; webhookUrl: string; webhookEvents: string[]; checks: { id: string; ok: boolean }[]; payments: TestPayment[] }
export const TEST_CHECK: Record<string, string> = {
  keys: 'Test keys saved and accepted by Razorpay', payment: 'A test payment went through the checkout', webhook: 'Razorpay told us about a payment (webhook)', refund: 'A test refund was completed',
  refundWebhook: 'Razorpay told us about a refund (webhook)', link: 'A payment link was paid, as at the door',
};
export const TEST_STATUS: Record<string, Look> = { OPEN: ['Not paid yet', 'neutral'], AUTHORIZED: ['Approved, not collected yet', 'warning'], PAID: ['Paid', 'success'], FAILED: ['Failed', 'danger'] };
export const TEST_REFUND: Record<string, string> = { PENDING: 'Refund sent, waiting for Razorpay', COMPLETED: 'Refunded', FAILED: 'Refund failed' };
/** Half, and all that is left; only amounts that Razorpay can refund. */
export function testRefunds(p: TestPayment): number[] {
  if (p.status !== 'PAID') return [];
  const half = Math.floor(p.amountPaise / 2), left = p.amountPaise - p.refundedPaise;
  return [...(p.refundedPaise === 0 && half >= 100 ? [half] : []), ...(left >= 100 ? [left] : [])];
}

// ── Payment mode ────────────────────────────────────────────────────────────
export interface PaymentMode { mode: 'live' | 'test'; restaurants: { id: string; name: string; liveReady: boolean; testReady: boolean; openLive: number; openTest: number }[] }
/** What the switch to the other mode means, and which restaurants would be left with cash only. */
export function modeSwitch(s: PaymentMode) {
  const test = s.mode === 'test';
  return {
    next: test ? ('live' as const) : ('test' as const), word: test ? 'LIVE' : 'TEST', title: test ? 'Go live' : 'Switch to test mode',
    warning: test ? 'From now on customers order for real and pay real money.' : 'Real customers cannot order for real while test mode is on. Everyone sees a notice on every page.',
    notReadyText: test ? 'These restaurants have no working live keys. Customers can pay them only with cash on delivery:' : 'These restaurants have no test keys. Their test orders can be paid only with cash on delivery:',
    notReady: s.restaurants.filter((r) => !(test ? r.liveReady : r.testReady)),
  };
}

// ── Flavrly PG ──────────────────────────────────────────────────────────────
export const PG_REQUEST: Record<string, Look> = { REQUESTED: ['Requested', 'warning'], APPROVED: ['Approved', 'success'], REJECTED: ['Rejected', 'danger'], DISABLED: ['Disabled', 'neutral'], NONE: ['Reset', 'neutral'] };
export type PgDecision = 'APPROVE' | 'REJECT' | 'DISABLE' | 'RESET';
export const pgDecisions = (status: string): PgDecision[] => [
  ...(status !== 'APPROVED' ? ['APPROVE' as const] : []), ...(status !== 'REJECTED' ? ['REJECT' as const] : []), ...(status !== 'DISABLED' ? ['DISABLE' as const] : []),
  ...(status === 'REJECTED' || status === 'DISABLED' ? ['RESET' as const] : []),
];
export interface PgAccount {
  id: string; restaurantId: string; restaurantName: string; gatewayMerchantId: string; vpa: string; legalEntityName: string; ifsc: string | null; accountLast4: string | null;
  status: string; verificationMethod: string | null; verifiedAt: string | null; disabledForNewAt: string | null; createdById: string | null; createdAt: string;
}
export const PG_ACCOUNT: Record<string, Look> = { PENDING_VERIFICATION: ['Waiting for verification', 'warning'], VERIFIED: ['Verified', 'success'], SUSPENDED: ['Suspended', 'neutral'], REVOKED: ['Revoked', 'danger'] };
export type AccountAction = 'VERIFY' | 'SUSPEND' | 'DISABLE_NEW' | 'ENABLE_NEW' | 'REVOKE';
export const ACCOUNT_ACTION: Record<AccountAction, string> = { VERIFY: 'Verify', SUSPEND: 'Suspend', DISABLE_NEW: 'Disable new payments', ENABLE_NEW: 'Re-enable new payments', REVOKE: 'Revoke' };
export const VERIFY_METHODS = ['Penny-drop / bank letter', 'Cancelled cheque + KYC', 'Gateway admin readback', 'Video call with owner'];
export function accountActions(a: Pick<PgAccount, 'status' | 'disabledForNewAt'>): AccountAction[] {
  switch (a.status) {
    case 'PENDING_VERIFICATION': return ['VERIFY', 'SUSPEND', 'REVOKE'];
    case 'VERIFIED': return [a.disabledForNewAt ? 'ENABLE_NEW' : 'DISABLE_NEW', 'SUSPEND', 'REVOKE'];
    case 'SUSPENDED': return ['VERIFY', 'REVOKE'];
    default: return [];
  }
}
export interface PgException { id: string; kind: string; status: string; restaurantName: string | null; attemptId: string | null; orderId: string | null; bankTransactionId: string | null; amountPaise: number | null; detail: unknown; createdAt: string }
export type PgRefundKind = 'ORDER' | 'LATE_PAYMENT' | 'OVERCOLLECTION';
export function pgRefundKind(e: PgException): PgRefundKind | null {
  if (!e.attemptId) return null;
  if (e.kind === 'LATE_PAYMENT' || e.kind === 'OVERCOLLECTION') return e.kind;
  if (e.kind !== 'RELEASE_HELD' || e.status !== 'ACKNOWLEDGED') return null;
  return (e.detail as { reason?: string } | null)?.reason === 'late_payment_accepted' ? 'LATE_PAYMENT' : 'ORDER';
}
export const pgCanAcceptLate = (e: PgException) => e.kind === 'LATE_PAYMENT' && !!e.bankTransactionId;
export const pgCanVoid = (e: PgException) => !!e.attemptId && ['CREATE_UNKNOWN', 'RECEIVER_MISMATCH', 'STALE_PENDING'].includes(e.kind);
export const pgCanAllocate = (e: PgException) => !!e.attemptId && !!e.bankTransactionId && e.kind !== 'LATE_PAYMENT' && e.kind !== 'OVERCOLLECTION';
/** The same key as the website's, so a refund asked for on both is one refund. */
export const pgRefundKey = (exceptionId: string, kind: PgRefundKind, amountPaise: number) => `ops-${exceptionId}-${kind}-${amountPaise}`;
interface Queue { oldestPendingAgeSec: number; retrying: number }
export interface PgOps {
  exceptions: PgException[];
  pendingEntries: { id: string; direction: string; amountPaise: number; bankReference: string; valueAt: string; enteredById: string | null; narrationRedacted: string | null; createdAt: string; restaurantName: string | null }[];
  proposals: { id: string; restaurantName: string | null; attemptId: string | null; bankTransactionId: string | null; amountPaise: number | null; proposedById: string | null; reason: string; createdAt: string; bankTxnStatus: string | null; decision: 'APPROVED' | 'REJECTED' | null }[];
  opsProposals: { id: string; action: string; attemptId: string | null; bankTransactionId: string | null; amountPaise: number | null; proposedById: string | null; reason: string; restaurantName: string | null; createdAt: string }[];
  deadInbox: { id: string; providerEventId: string | null; eventType: string; attempts: number; error: string | null; createdAt: string; redacted: boolean }[];
  deadOutbox: { id: string; topic: string; aggregateId: string; attempts: number; lastError: string | null; createdAt: string }[];
  inbox: Queue & { pending: number; deadLettered: number }; outbox: Queue & { backlog: number; dead: number };
  stale: { over30m: Record<string, number>; over24h: number }; unmatchedCredits: number;
  accounts: { id: string; vpa: string; status: string; restaurantName: string }[];
}
export const proposalOpen = (p: PgOps['proposals'][number]) => !p.decision && (p.bankTxnStatus === 'UNMATCHED' || p.bankTxnStatus === 'REVIEW_REQUIRED');
export const OPS_ACTION: Record<string, string> = { LATE_ACCEPT: 'Accept late payment', ATTEMPT_VOID: 'Void attempt', REVERSAL: 'Bank reversal' };
export const OPS_APPROVE: Record<string, string> = {
  LATE_ACCEPT: 'Approving sends this order to the restaurant for confirmation. The payment is captured only when the restaurant confirms.',
  ATTEMPT_VOID: 'Approving closes the attempt (if it still has no payment evidence) and lets the customer pay again.',
  REVERSAL: 'Approving marks the credit REVERSED and opens a REVERSAL exception. The order is not changed.',
};
const age = (sec: number) => (sec < 120 ? `${sec}s` : sec < 7200 ? `${Math.round(sec / 60)}m` : `${Math.round(sec / 3600)}h`);
export function pgHealth(o: PgOps): { label: string; value: string; warn: boolean }[] {
  const stale = Object.values(o.stale.over30m).reduce((n, x) => n + x, 0);
  const over = (label: string, n: number, limit = 0) => ({ label, value: String(n), warn: n > limit });
  const old = (label: string, sec: number) => ({ label, value: age(sec), warn: sec > 600 });
  return [
    over('Webhook inbox pending', o.inbox.pending, 20), old('Webhook oldest pending', o.inbox.oldestPendingAgeSec), over('Webhook retrying', o.inbox.retrying), over('Webhook dead letters', o.inbox.deadLettered),
    over('Outbox backlog', o.outbox.backlog, 20), old('Outbox oldest pending', o.outbox.oldestPendingAgeSec), over('Outbox retrying', o.outbox.retrying), over('Outbox dead', o.outbox.dead),
    over('Pending > 30 min', stale), over('Pending > 24 h', o.stale.over24h), over('Unmatched bank credits', o.unmatchedCredits), over('Open exceptions', o.exceptions.length),
  ];
}
