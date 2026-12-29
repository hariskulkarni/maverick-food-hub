/** Dates in the rider app are India dates, whatever zone the phone is set to (UTC+05:30, no daylight saving). */
export const IST = 'Asia/Kolkata';

/** India wall clock of `d`, to be read with the UTC getters or toISOString(). */
export function toIstClock(d: Date = new Date()): Date {
  return new Date(d.getTime() + 330 * 60_000);
}

/** The India calendar day of `d` as YYYY-MM-DD. */
export function istDayKey(d: Date = new Date()): string {
  return toIstClock(d).toISOString().slice(0, 10);
}
