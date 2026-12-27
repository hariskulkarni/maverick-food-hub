import { phonePeStatusPollDelays } from '@/lib/phonepe-poll';

/** Which status endpoint owns this order's latest payment. */
export type Rail = 'razorpay' | 'phonepe' | 'youpi';

export type Phase =
  | 'CONFIRMING'
  /** Razorpay only: we stopped polling without an answer. */
  | 'STILL_CONFIRMING'
  | 'PAID'
  /** Razorpay only: the gateway says no money was taken. */
  | 'UNPAID'
  | 'REFUNDING'
  | 'REFUND_SENT'
  /** Razorpay only: the order is closed, the money is here and no refund is under way. */
  | 'NOT_REFUNDED'
  /** PhonePe / Flavrly PG only. */
  | 'FAILED';

export const STATUS_ENDPOINT: Record<Rail, string> = {
  razorpay: '/api/payments/rzp/status',
  phonepe: '/api/payments/phonepe/status',
  youpi: '/api/payments/youpi/status',
};

/** Anything we do not recognise means "still confirming", never "failed". */
export function phaseFrom(rail: Rail, data: { state?: unknown; refundSent?: unknown; indeterminate?: unknown }): Phase {
  if (rail === 'razorpay') {
    if (data.state === 'REFUNDING') return data.refundSent === true ? 'REFUND_SENT' : 'REFUNDING';
    return data.state === 'PAID' || data.state === 'UNPAID' || data.state === 'NOT_REFUNDED' ? data.state : 'CONFIRMING';
  }
  if (data.state === 'COMPLETED') return 'PAID';
  // `indeterminate`: PhonePe could not be reached, so the payment may well have worked.
  return data.state === 'FAILED' && !data.indeterminate ? 'FAILED' : 'CONFIRMING';
}

/**
 * Poll cadence — PhonePe's own prescribed Order Status schedule (UAT checklist
 * §3), not an improvised one: every 3s for 30s, then 6s for 60s, 10s for 60s,
 * 30s for 60s, then every 60s. Razorpay polls use the same schedule.
 *
 * We skip their opening 20-second wait because the browser landing here IS the
 * signal that the customer finished, and the return route has already performed
 * the first status check server-side.
 *
 * Each poll can cost one upstream gateway call, so respecting the cadence is
 * also what keeps us from hammering a rate-limited API.
 */
const MAX_POLL_MS = 5 * 60_000;
const POLL_SCHEDULE_MS = phonePeStatusPollDelays({ skipInitialWait: true, maxTotalMs: MAX_POLL_MS });
const SLOW_AFTER_MS = 30_000;

export interface StatusUpdate {
  phase?: Phase;
  slow?: boolean;
  message?: string | null;
  canRetry?: boolean;
}

/** Ask our server until there is a definite answer. Returns the stop function. */
export function watchPayment(o: {
  orderId: string;
  rail: Rail;
  /** True while the payment window is open over the page. */
  isPaused: () => boolean;
  onUpdate: (u: StatusUpdate) => void;
  /** Go to the order page, after a pause so a confirmation can be read. */
  onLeave: (delayMs: number) => void;
}): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let attempt = 0;
  let unpaidAnswers = 0;
  let phase: Phase = 'CONFIRMING';
  const startedAt = Date.now();

  /** Returns true when the answer is final. */
  const check = async (): Promise<boolean> => {
    const res = await fetch(`${STATUS_ENDPOINT[o.rail]}?orderId=${encodeURIComponent(o.orderId)}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const data = await res.json();
    if (stopped || o.isPaused()) return false;

    phase = phaseFrom(o.rail, data);
    // Say "not paid" only when two checks in a row agree, and keep checking after that.
    unpaidAnswers = phase === 'UNPAID' ? unpaidAnswers + 1 : 0;
    if (unpaidAnswers === 1) phase = 'CONFIRMING';

    const update: StatusUpdate = { phase };
    if (o.rail === 'youpi') {
      if (typeof data.message === 'string') update.message = data.message;
      update.canRetry = data.canRetry === true;
    } else if (phase === 'FAILED') {
      update.message = data.error ?? null;
    }
    o.onUpdate(update);
    if (phase === 'PAID') o.onLeave(1400);
    return phase !== 'CONFIRMING' && phase !== 'UNPAID';
  };

  const poll = async () => {
    // A network blip or an error on our own endpoint is not an answer: keep polling.
    if (!o.isPaused() && (await check().catch(() => false))) return;
    if (stopped) return;
    const waited = Date.now() - startedAt;
    if (waited > SLOW_AFTER_MS) o.onUpdate({ slow: true });
    if (waited > MAX_POLL_MS) {
      if (o.rail !== 'razorpay') o.onLeave(0);
      else if (phase !== 'UNPAID') o.onUpdate({ phase: 'STILL_CONFIRMING' });
      return;
    }
    timer = setTimeout(poll, POLL_SCHEDULE_MS[Math.min(attempt, POLL_SCHEDULE_MS.length - 1)]);
    attempt += 1;
  };

  void poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
