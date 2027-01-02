import { addDaysToKey, istDayKey } from './ist';

/** What riders are promised ("We pay within 3 working days"). The texts name the number too. */
const WORKING_DAYS = 3;

/**
 * True when a withdrawal still open at `now` is past the promise.
 * shortcut: every day but Sunday counts as a working day, so a public holiday flags a request early, never late.
 */
export function payoutIsLate(requestedAt: Date, now = new Date()): boolean {
  let day = istDayKey(requestedAt);
  for (let left = WORKING_DAYS; left > 0; ) {
    day = addDaysToKey(day, 1);
    if (new Date(`${day}T00:00:00Z`).getUTCDay() !== 0) left--;
  }
  return istDayKey(now) > day;
}
