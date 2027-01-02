/**
 * The rules and words of the website's payment pages of a restaurant (Razorpay, Razorpay setup, Flavrly PG). Pure: no
 * React, no native code. apps/web/__tests__/lib/admin-app-money.test.ts compares the two.
 */
import { dayClock } from './format';
import { exact } from './orders';

/** Tone of lib/theme, written out: importing it would bring React Native's types into the website's type check. */
type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
type Look = [label: string, tone: Tone];

/** Whole paise as rupees. A missing amount is a dash, never zero. */
export const rupees = (paise: number | null | undefined) => (paise == null ? '—' : exact(paise / 100));

// ── Razorpay lists ──────────────────────────────────────────────────────────
export type Tab = 'payments' | 'refunds' | 'disputes' | 'settlements';
export const TABS: { id: Tab; label: string }[] = [{ id: 'payments', label: 'Payments' }, { id: 'refunds', label: 'Refunds' }, { id: 'disputes', label: 'Disputes' }, { id: 'settlements', label: 'Settlements' }];
/** One row of any of the four lists; each list fills its own part. */
export interface MoneyRow {
  id: string; status: string; amountPaise: number; createdAt?: string; orderId?: string | null; orderCode?: string | null; error?: string | null;
  extra?: boolean; feePaise?: number | null; refundedPaise?: number; gatewayPaymentId?: string | null; settlementUtr?: string | null;
  gatewayRefundId?: string | null; arn?: string | null;
  phase?: string; reasonCode?: string | null; respondBy?: string | null;
  feesPaise?: number; taxPaise?: number; utr?: string | null;
}
export const STATUS: Record<Tab, Record<string, Look>> = {
  payments: {
    CAPTURED: ['Paid', 'success'], PENDING: ['Waiting for payment', 'neutral'], AUTHORIZED: ['Approved, not collected yet', 'warning'],
    FAILED: ['Failed', 'danger'], REFUNDED: ['Refunded', 'neutral'],
  },
  refunds: { PENDING: ['Sent, waiting for confirmation', 'warning'], COMPLETED: ['Refunded', 'success'], FAILED: ['Failed', 'danger'] },
  disputes: { open: ['Needs an answer', 'danger'], under_review: ['Bank is reviewing', 'warning'], won: ['Won', 'success'], lost: ['Lost', 'danger'], closed: ['Closed', 'neutral'] },
  settlements: { created: ['Being prepared', 'neutral'], processed: ['Sent to bank', 'success'], failed: ['Failed', 'danger'] },
};
const FILTERS: Record<Tab, Record<string, string>> = {
  payments: { EXTRA: 'Extra payments to send back', WRONG_AMOUNT: 'Wrong amount taken', CASH_TOO: 'Paid in cash and online' },
  refunds: { OWED: 'Failed and still owed' }, disputes: {}, settlements: {},
};
export const statusChoices = (tab: Tab) => [
  { id: '', label: 'All' }, ...Object.entries(STATUS[tab]).map(([id, [label]]) => ({ id, label })), ...Object.entries(FILTERS[tab]).map(([id, label]) => ({ id, label })),
];
export const NOTHING: Record<Tab, string> = {
  payments: 'No Razorpay payments yet. They appear here as soon as a customer starts paying.',
  refunds: 'No refunds sent through Razorpay yet.',
  disputes: 'No disputes. A dispute is when a customer asks their bank to take a payment back.',
  settlements: 'No settlements yet. Razorpay sends money to the bank in batches, and each batch is listed here.',
};
/** A second payment on a paid order is stored as AUTHORIZED, but the money was collected. */
export function look(tab: Tab, r: MoneyRow): Look {
  const key = tab === 'payments' ? (r.extra && r.status === 'AUTHORIZED' ? 'CAPTURED' : r.status) : tab === 'refunds' ? r.status : r.status.toLowerCase();
  return STATUS[tab][key] ?? [r.status.replace(/_/g, ' '), 'neutral'];
}
/** An extra payment that has not gone back yet. */
export const mustGoBack = (r: MoneyRow) => !!r.extra && (r.refundedPaise ?? 0) < r.amountPaise;

export function deadline(respondBy: string | null | undefined, now = Date.now()): { text: string; left: string; urgent: boolean } {
  if (!respondBy) return { text: 'No deadline given', left: '', urgent: false };
  const hours = (new Date(respondBy).getTime() - now) / 3_600_000;
  const left = hours < 0 ? 'deadline passed' : hours < 1 ? 'less than 1 hour left'
    : hours < 2 ? '1 hour left' : hours < 48 ? `${Math.floor(hours)} hours left` : `${Math.floor(hours / 24)} days left`;
  return { text: dayClock(respondBy), left, urgent: hours < 72 };
}

export interface Attention { openDisputes: number; nextDisputeDeadline: string | null; failedRefunds: number; extraCaptures: number; amountMismatches: number; paidCashToo: number; deadLetteredEvents: number }
export function attentionItems(a: Attention): { n: number; title: string; detail: string; go?: [Tab, string] }[] {
  const due = deadline(a.nextDisputeDeadline);
  return [
    { n: a.openDisputes, title: 'Disputes to answer', detail: a.nextDisputeDeadline ? `Next deadline: ${due.text} (${due.left})` : 'Answer in the Razorpay Dashboard', go: ['disputes', 'open'] as [Tab, string] },
    { n: a.failedRefunds, title: 'Refunds that failed', detail: 'The customer has not received this money', go: ['refunds', 'OWED'] as [Tab, string] },
    { n: a.extraCaptures, title: 'Extra payments', detail: 'Paid twice, or paid after cancelling. This money must go back.', go: ['payments', 'EXTRA'] as [Tab, string] },
    { n: a.amountMismatches, title: 'Wrong amount taken', detail: 'Razorpay took money that does not match the order, so the order is not paid. Open the payment in the Razorpay Dashboard and refund it there.', go: ['payments', 'WRONG_AMOUNT'] as [Tab, string] },
    { n: a.paidCashToo, title: 'Paid in cash and online', detail: 'The rider took cash and the customer also paid online. Ask the rider and the customer, then return one of the two payments.', go: ['payments', 'CASH_TOO'] as [Tab, string] },
    { n: a.deadLetteredEvents, title: 'Razorpay messages not processed', detail: 'Contact Flavrly support so we can check your payments.' },
  ].filter((i) => i.n > 0);
}

// ── Razorpay setup ──────────────────────────────────────────────────────────
export interface SetupStatus {
  connection: 'CONNECTED' | 'DISCONNECTED' | 'FAILED'; owner: { id: string; name: string } | null; inherited: boolean; activeGateway: 'RAZORPAY' | 'PHONEPE' | null;
  site: 'live' | 'demo'; mode: 'test' | 'live' | null; keyIdMasked: string | null; webhookUrl: string | null; webhookSecretSet: boolean; webhookEvents: string[];
  lastWebhookAt: string | null; lastError: string | null; acceptingPayments: boolean; blockers: { code: string; message: string }[]; openPayments: number;
}
export type StepId = 'keys' | 'test' | 'webhook' | 'secret' | 'website' | 'ready';
export const STEPS: { id: StepId; title: string }[] = [
  { id: 'keys', title: 'Get your keys from Razorpay' }, { id: 'test', title: 'Paste your keys and test them' }, { id: 'webhook', title: 'Tell Razorpay where to send updates' },
  { id: 'secret', title: 'Save the secret and connect' }, { id: 'website', title: 'Get your website approved' }, { id: 'ready', title: 'Check that you are ready' },
];
/** `check`: only the owner can confirm it, so it never reads as done. */
export const STEP_STATE = { done: 'Done', todo: 'To do', check: 'Check in Razorpay' } as const;
/** This restaurant has its own working keys, not those of the parent brand. */
export const hasOwnKeys = (s: SetupStatus) => s.connection === 'CONNECTED' && !s.inherited;
/** An inherited status carries the parent's address; this restaurant's own one ends in its own id. */
export const ownWebhookUrl = (s: SetupStatus, restaurantId: string) => (s.webhookUrl && s.inherited ? s.webhookUrl.replace(/[^/]+$/, restaurantId) : s.webhookUrl);
export function readiness(s: SetupStatus): { ok: boolean; text: string }[] {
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
export function stepStates(s: SetupStatus): Record<StepId, keyof typeof STEP_STATE> {
  const own = hasOwnKeys(s) && !s.blockers.some((b) => b.code === 'LIVE_KEYS_IN_DEMO');
  const secret = own && s.webhookSecretSet;
  return {
    keys: own || (s.connection === 'FAILED' && !s.inherited) ? 'done' : 'todo',
    test: own ? 'done' : 'todo',
    webhook: !secret ? 'todo' : s.lastWebhookAt ? 'done' : 'check',
    secret: secret ? 'done' : 'todo',
    website: 'check',
    ready: readiness(s).every((r) => r.ok) ? 'done' : 'todo',
  };
}
/** The step that clears a blocker; nothing when the fix is outside this restaurant's Razorpay setup. */
export const BLOCKER_STEP: Partial<Record<string, StepId>> = { NOT_CONNECTED: 'keys', KEYS_FAILED: 'test', WEBHOOK_SECRET_MISSING: 'webhook', TEST_KEYS_IN_PRODUCTION: 'website', LIVE_KEYS_IN_DEMO: 'keys' };
export function firstOpenStep(s: SetupStatus): StepId {
  const fix = s.inherited ? undefined : s.blockers.map((b) => BLOCKER_STEP[b.code]).find(Boolean);
  if (fix) return fix;
  if (!hasOwnKeys(s)) return 'keys';
  return s.mode === 'test' && s.site === 'live' ? 'website' : 'ready';
}
export const setupHeadline = (s: SetupStatus) =>
  s.acceptingPayments ? (s.mode === 'test' ? 'Razorpay is working in Test Mode' : 'Customers can pay with Razorpay')
  : s.connection === 'FAILED' ? 'Your Razorpay connection stopped working'
  : s.connection === 'CONNECTED' ? 'Razorpay is connected, but not taking payments' : 'Razorpay is not connected yet';
export const gatewayText = (s: SetupStatus) =>
  s.activeGateway === 'PHONEPE' ? (s.connection === 'CONNECTED' ? 'PhonePe. Razorpay is connected but not used for new payments.' : 'PhonePe')
  : s.activeGateway === 'RAZORPAY' ? 'Razorpay' : 'None. Customers cannot pay online.';
export const openPaymentsText = (n: number) =>
  n === 0 ? 'No payments are open right now.' : `${n === 1 ? '1 payment is' : `${n} payments are`} still open. A customer may be paying right now. It is safer to wait until this reaches zero.`;
export const isKeyId = (v: string) => /^rzp_(test|live)_\w+$/.test(v.trim());

// ── Razorpay Test Mode ──────────────────────────────────────────────────────
export interface TestPayment {
  id: string; kind: 'CHECKOUT' | 'LINK'; status: 'OPEN' | 'AUTHORIZED' | 'PAID' | 'FAILED'; amountPaise: number; refundedPaise: number;
  refundStatus: 'PENDING' | 'COMPLETED' | 'FAILED' | null; gatewayPaymentId: string | null; linkUrl: string | null; createdAt: string;
}
export interface TestStatus { keyIdMasked: string | null; webhookUrl: string; webhookEvents: string[]; checks: { id: string; ok: boolean }[]; payments: TestPayment[] }
export const TEST_CHECK: Record<string, string> = {
  keys: 'Test keys saved and accepted by Razorpay', payment: 'A test payment went through the checkout', webhook: 'Razorpay told us about a payment (webhook)',
  refund: 'A test refund was completed', refundWebhook: 'Razorpay told us about a refund (webhook)', link: 'A payment link was paid, as at the door',
};
export const TEST_PAYMENT: Record<TestPayment['status'], Look> = { OPEN: ['Not paid yet', 'neutral'], AUTHORIZED: ['Approved, not collected yet', 'warning'], PAID: ['Paid', 'success'], FAILED: ['Failed', 'danger'] };
export const TEST_REFUND: Record<NonNullable<TestPayment['refundStatus']>, string> = { PENDING: 'Refund sent, waiting for Razorpay', COMPLETED: 'Refunded', FAILED: 'Refund failed' };
/** Rupees typed by a person as paise, from ₹1 to ₹10,000, or null. */
export function toPaise(v: string): number | null {
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(v.trim())) return null;
  const paise = Math.round(Number(v) * 100);
  return paise >= 100 && paise <= 1_000_000 ? paise : null;
}

// ── Flavrly PG ──────────────────────────────────────────────────────────────
export type Bucket = 'awaiting' | 'observed' | 'captured' | 'review' | 'failed' | 'refunds';
export const BUCKETS: Record<Bucket, string> = {
  awaiting: 'Awaiting payment', observed: 'Paid, awaiting bank verification', captured: 'Confirmed (bank-verified)', review: 'Review required', failed: 'Failed / expired', refunds: 'Refunds',
};
export const PG_STATE: Record<string, Look> = {
  CREATED: ['Checkout created', 'neutral'], CREATE_UNKNOWN: ['Checkout outcome unknown; being checked', 'warning'], AWAITING_PAYMENT: ['Waiting for the customer to pay', 'neutral'],
  OBSERVED: ['Gateway saw the payment; waiting for the bank credit', 'warning'], BANK_VERIFIED: ['Bank credit found', 'info'], CAPTURED: ['Confirmed by bank statement; order released', 'success'],
  REVIEW_REQUIRED: ['Needs platform review', 'danger'], FAILED: ['Failed', 'danger'], EXPIRED: ['Expired before payment', 'neutral'], CANCELLED: ['Cancelled', 'neutral'],
  REFUND_PENDING: ['Refund pending', 'warning'], REFUNDED: ['Refunded', 'neutral'],
};
export interface PgRefund { refundId: string; method: string; amountPaise: number; destinationRef: string | null; reason: string | null; createdAt: string; orderCode: string | null; mine: boolean; approved: boolean }
export interface PgHeld { exceptionId: string; orderId: string | null; orderCode: string | null; amountPaise: number | null; reason: 'stale_release' | 'late_payment_accepted'; createdAt: string }
export interface PgImport { id: string; fileName: string; insertedCount: number; duplicateCount: number; rejectedCount: number; status: string; createdAt: string }
export interface Pg {
  feature: string | null;
  accounts: { id: string; vpa: string; status: string; legalEntityName: string; ifsc: string | null; accountLast4: string | null; paused: boolean }[];
  counts: Record<Bucket, number>;
  attempts: { id: string; orderId: string; orderCode: string | null; state: string; amountPaise: number; utr: string | null; reviewReason: string | null; createdAt: string }[];
  unmatchedCredits: { id: string; amountPaise: number; bankReference: string; valueAt: string; source: string; status: string; narrationRedacted: string | null }[];
  exceptions: { id: string; kind: string; status: string; amountPaise: number | null; orderCode: string | null; createdAt: string }[];
  imports: PgImport[]; refunds: PgRefund[]; heldOrders: PgHeld[];
  health: { staleObserved: number; lastWebhookAt: string | null; releasePending: number; releaseDead: number };
}
/** A code of the server as words: "LATE_PAYMENT" reads "Late payment". */
export const words = (code: string) => { const s = code.replace(/_/g, ' ').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };

// ── Bank statement ──────────────────────────────────────────────────────────
export const MAX_STATEMENT_BYTES = 2_000_000;
export const DATE_FORMATS = ['DD/MM/YYYY', 'DD-MM-YYYY', 'YYYY-MM-DD', 'DD-MMM-YYYY', 'DD MMM YYYY'];
export type StatementField = 'date' | 'valueDate' | 'reference' | 'credit' | 'debit' | 'narration';
export const STATEMENT_FIELDS: { key: StatementField; label: string; required: boolean; guess: RegExp }[] = [
  { key: 'date', label: 'Transaction date', required: true, guess: /^(txn |tran |transaction )?date$/i },
  { key: 'valueDate', label: 'Value date', required: false, guess: /value/i },
  { key: 'reference', label: 'Reference / UTR', required: true, guess: /utr|ref|chq/i },
  { key: 'credit', label: 'Credit amount', required: true, guess: /credit|deposit|\bcr\b/i },
  { key: 'debit', label: 'Debit amount', required: false, guess: /debit|withdraw|\bdr\b/i },
  { key: 'narration', label: 'Narration', required: false, guess: /narration|description|particulars|remarks|details/i },
];
/** One line of a CSV file with quotes, only to offer the column names. */
function splitLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  return [...out, cur.trim()];
}
/** The column names: among the first 40 lines, the fullest one that mentions a date. */
export function statementColumns(text: string): string[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).slice(0, 40).map(splitLine).filter((c) => c.some((x) => /date/i.test(x)));
  return (lines.sort((a, b) => b.filter(Boolean).length - a.filter(Boolean).length)[0] ?? []).filter(Boolean);
}
export function guessColumns(columns: string[]): Partial<Record<StatementField, string>> {
  const map: Partial<Record<StatementField, string>> = {};
  for (const f of STATEMENT_FIELDS) {
    const hit = columns.find((x) => f.guess.test(x) && !Object.values(map).includes(x));
    if (hit) map[f.key] = hit;
  }
  return map;
}
