import { fmtDate, money } from '@/lib/utils';
import type { RzpAttention, RzpBlockerCode, RzpSetupStatus } from '@/lib/razorpay-types';

/** Integer paise as rupees in Indian grouping: 12345678 -> "₹1,23,456.78". */
export const inr = (paise: number) => money(paise / 100, { decimal: true });

/** Indian time whatever the viewer's device clock says. */
export const whenIst = (iso: string) =>
  fmtDate(iso, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new Error('We could not reach Flavrly. Check your internet connection and try again.');
  }
  if (r.ok) return (await r.json()) as T;
  if (r.status === 401) throw new Error('Your session has ended. Sign in again to continue.');
  if (r.status === 403) throw new Error('Your account does not have access to this.');
  const text = await r.text().catch(() => '');
  let message = '';
  try {
    message = (JSON.parse(text) as { error?: string }).error ?? '';
  } catch {
    if (r.status < 500 && text.length < 200) message = text;
  }
  throw new Error(message || 'Something went wrong on our side. Try again in a minute.');
}

export type StepId = 'keys' | 'test' | 'webhook' | 'secret' | 'website' | 'ready';
/** `check` = only the owner can confirm it; we never claim it is done. */
export type StepState = 'done' | 'todo' | 'check';

/** This restaurant has its own working keys, not the parent brand's. */
export const hasOwnKeys = (s: RzpSetupStatus) => s.connection === 'CONNECTED' && !s.inherited;

/** An inherited status carries the parent's address; this restaurant's own one ends in its own id. */
export const ownWebhookUrl = (s: RzpSetupStatus, restaurantId: string) =>
  s.webhookUrl && s.inherited ? s.webhookUrl.replace(/[^/]+$/, restaurantId) : s.webhookUrl;

/** The rows of the ready check. Step 6 is done only when every one of them is. */
export function readiness(s: RzpSetupStatus): { ok: boolean; text: string }[] {
  const working = s.connection === 'CONNECTED';
  const whose = s.inherited ? `the keys of ${s.owner?.name ?? 'the parent brand'}` : 'the saved keys';
  return [
    { ok: working, text: s.connection === 'DISCONNECTED' ? 'No keys saved' : !working ? `Razorpay does not accept ${whose}` : s.inherited ? `Uses ${whose}` : 'Keys work' },
    { ok: s.webhookSecretSet, text: s.webhookSecretSet ? 'Webhook secret saved' : 'Webhook secret missing' },
    { ok: !!s.lastWebhookAt, text: s.lastWebhookAt ? `Last message from Razorpay: ${whenIst(s.lastWebhookAt)}` : 'No message from Razorpay yet. One arrives after your first payment.' },
    { ok: s.mode === (s.site === 'demo' ? 'test' : 'live'), text: s.mode === 'live' ? 'Live keys: real payments' : s.mode === 'test' ? 'Test keys: no real money' : 'No mode yet' },
    { ok: s.acceptingPayments, text: s.acceptingPayments ? 'Customers can pay through Razorpay' : 'Customers cannot pay through Razorpay yet' },
  ];
}

export function stepStates(s: RzpSetupStatus): Record<StepId, StepState> {
  const own = hasOwnKeys(s) && !s.blockers.some((b) => b.code === 'LIVE_KEYS_IN_DEMO');
  const secret = own && s.webhookSecretSet;
  return {
    // Keys that stopped working were still fetched once: the fix is to paste working ones in step 2.
    keys: own || (s.connection === 'FAILED' && !s.inherited) ? 'done' : 'todo',
    test: own ? 'done' : 'todo',
    webhook: !secret ? 'todo' : s.lastWebhookAt ? 'done' : 'check',
    secret: secret ? 'done' : 'todo',
    website: 'check',
    ready: readiness(s).every((r) => r.ok) ? 'done' : 'todo',
  };
}

/** The step that clears a blocker, or null when the fix is outside this restaurant's Razorpay setup. */
export const BLOCKER_STEP: Record<RzpBlockerCode, StepId | null> = {
  NOT_CONNECTED: 'keys',
  KEYS_FAILED: 'test',
  WEBHOOK_SECRET_MISSING: 'webhook',
  TEST_KEYS_IN_PRODUCTION: 'website',
  LIVE_KEYS_IN_DEMO: 'keys',
  PHONEPE_ACTIVE: null,
  PAYMENTS_PAUSED: null,
};

/** The step to open first: where the first blocker is fixed, else the earliest one we know is unfinished. */
export function firstOpenStep(s: RzpSetupStatus): StepId {
  const fix = s.inherited ? null : s.blockers.map((b) => BLOCKER_STEP[b.code]).find((step) => step !== null);
  if (fix) return fix;
  if (!hasOwnKeys(s)) return 'keys';
  return s.mode === 'test' && s.site === 'live' ? 'website' : 'ready';
}

export function deadline(respondBy: string | null, now = Date.now()): { date: string; left: string; text: string; urgent: boolean } {
  if (!respondBy) return { date: 'No deadline given', left: '', text: 'No deadline given', urgent: false };
  const hours = (new Date(respondBy).getTime() - now) / 3_600_000;
  const left =
    hours < 0 ? 'deadline passed'
    : hours < 1 ? 'less than 1 hour left'
    : hours < 48 ? `${Math.floor(hours)} ${Math.floor(hours) === 1 ? 'hour' : 'hours'} left`
    : `${Math.floor(hours / 24)} days left`;
  const date = whenIst(respondBy);
  return { date, left, text: `${date} (${left})`, urgent: hours < 72 };
}

export const needsAttention = (a: RzpAttention) =>
  a.openDisputes + a.failedRefunds + a.extraCaptures + a.amountMismatches + a.paidCashToo + a.deadLetteredEvents > 0;
