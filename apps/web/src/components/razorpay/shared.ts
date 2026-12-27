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

export function stepStates(s: RzpSetupStatus): Record<StepId, StepState> {
  const own = hasOwnKeys(s);
  return {
    keys: own ? 'done' : 'todo',
    test: own ? 'done' : 'todo',
    webhook: own && s.lastWebhookAt ? 'done' : 'todo',
    secret: own && s.webhookSecretSet ? 'done' : 'todo',
    website: 'check',
    ready: s.acceptingPayments ? 'done' : 'todo',
  };
}

/** The step to open first: the earliest one we know is unfinished. */
export function firstOpenStep(s: RzpSetupStatus): StepId {
  if (!hasOwnKeys(s)) return 'keys';
  if (!s.webhookSecretSet) return 'webhook';
  return s.mode === 'test' ? 'website' : 'ready';
}

/** The step that clears a blocker, or null when the fix is outside this restaurant's Razorpay setup. */
export const BLOCKER_STEP: Record<RzpBlockerCode, StepId | null> = {
  NOT_CONNECTED: 'keys',
  KEYS_FAILED: 'test',
  WEBHOOK_SECRET_MISSING: 'webhook',
  TEST_KEYS_IN_PRODUCTION: 'website',
  PHONEPE_ACTIVE: null,
  PAYMENTS_PAUSED: null,
};

export function deadline(respondBy: string | null, now = Date.now()): { text: string; urgent: boolean } {
  if (!respondBy) return { text: 'No deadline given', urgent: false };
  const hours = (new Date(respondBy).getTime() - now) / 3_600_000;
  const left =
    hours < 0 ? 'deadline passed'
    : hours < 1 ? 'less than 1 hour left'
    : hours < 48 ? `${Math.floor(hours)} ${Math.floor(hours) === 1 ? 'hour' : 'hours'} left`
    : `${Math.floor(hours / 24)} days left`;
  return { text: `${whenIst(respondBy)} (${left})`, urgent: hours < 72 };
}

export const needsAttention = (a: RzpAttention) =>
  a.openDisputes + a.failedRefunds + a.extraCaptures + a.amountMismatches + a.deadLetteredEvents > 0;
