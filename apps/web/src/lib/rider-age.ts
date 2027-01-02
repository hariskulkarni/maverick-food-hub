import { istDayKey } from './ist';

export const RIDER_MIN_AGE = 18;

/** Null when this person is old enough today in India, otherwise what is wrong. `dob`: YYYY-MM-DD, or a date column. */
export function riderAgeProblem(dob: string | Date | null | undefined, now: Date = new Date()): string | null {
  const day = dob instanceof Date ? dob.toISOString().slice(0, 10) : (dob ?? '');
  const real = /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= '1900' && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
  if (!real) return 'Enter the date of birth.';
  const birthday18 = `${Number(day.slice(0, 4)) + RIDER_MIN_AGE}${day.slice(4)}`;
  return birthday18 > istDayKey(now) ? 'A rider must be 18 or older.' : null;
}
