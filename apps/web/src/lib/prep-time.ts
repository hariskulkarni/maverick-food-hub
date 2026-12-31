/** Food preparation time: the rules shared by the server, the staff boards and the customer's order page. */
import { fmtDate } from './utils';

/** Minutes the kitchen can choose: steps of 5, up to 2 hours. */
export const PREP_CHOICES = Array.from({ length: 24 }, (_, i) => (i + 1) * 5);
export const PREP_MAX_MIN = 120;

type PrepOrder = { status: string; scheduledFor?: string | Date | null; estimatedReadyAt?: string | Date | null };

/** A prediction as one of the choices, rounded up so the customer is not promised too early. */
export function prepChoice(minutes: number): number {
  return Math.min(PREP_MAX_MIN, Math.max(5, Math.ceil(minutes / 5) * 5));
}

/** The status that starts the clock. A scheduled order is accepted long before it is cooked. */
export function cookingStartsAt(o: { scheduledFor?: string | Date | null }): 'ACCEPTED' | 'PREPARING' {
  return o.scheduledFor ? 'PREPARING' : 'ACCEPTED';
}

/** The next step starts the clock, so this is when the kitchen chooses the minutes. */
export function isBeforeCooking(o: PrepOrder): boolean {
  return o.status === (o.scheduledFor ? 'ACCEPTED' : 'RECEIVED');
}

/** The clock is running and the food is not ready yet. */
export function isCooking(o: PrepOrder): boolean {
  return o.status === 'PREPARING' || (o.status === 'ACCEPTED' && !o.scheduledFor);
}

export function clockTime(d: string | Date): string {
  return fmtDate(d, { hour: 'numeric', minute: '2-digit' });
}

const NEXT_STEP: Record<string, string> = {
  PICKUP: 'You can collect it as soon as it is ready.',
  DINE_IN: 'We will serve it as soon as it is ready.',
};

/**
 * What the customer reads while the food is being made, or null when there is nothing to say.
 * `announce` is for screen readers: it changes only when the news changes, not every minute.
 */
export function prepMessage(
  o: PrepOrder & { fulfillmentType?: string | null },
  now: number,
): { title: string; detail: string; announce: string; late: boolean } | null {
  if (o.status === 'ACCEPTED' && o.scheduledFor) {
    const title = 'Your order is accepted.';
    const detail = 'Cooking starts closer to your scheduled time.';
    return { title, detail, announce: `${title} ${detail}`, late: false };
  }
  if (!isCooking(o) || !o.estimatedReadyAt) return null;
  if (new Date(o.estimatedReadyAt).getTime() <= now) {
    const title = 'Your food is taking a little longer than expected.';
    const detail = 'The kitchen is still working on it.';
    return { title, detail, announce: `${title} ${detail}`, late: true };
  }
  const title = `Preparing your food. Ready around ${clockTime(o.estimatedReadyAt)}.`;
  return {
    title,
    detail: NEXT_STEP[o.fulfillmentType ?? ''] ?? 'Delivery takes some more time after that.',
    announce: title,
    late: false,
  };
}

/** Time left as a timer: 24:09, or 1:04:09 above an hour. Never below zero. */
export function timerText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${two(m)}` : m}:${two(s % 60)}`;
}
