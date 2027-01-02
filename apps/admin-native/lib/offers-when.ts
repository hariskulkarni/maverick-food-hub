/** Days and times of promotions, in India time. No React here: the website's tests run this file. */
export interface Hours { dayOfWeek: number; startMin: number; endMin: number }

const SHIFT = 330 * 60_000;
const DAY = 1440;
const ALL = [0, 1, 2, 3, 4, 5, 6];
export const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The calendar day ("2027-01-31"), the weekday and the minute of the day in India. */
export function indiaTime(at: string | number | Date) {
  const d = new Date(new Date(at).getTime() + SHIFT);
  return { day: d.toISOString().slice(0, 10), dayOfWeek: d.getUTCDay(), minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
export const indiaInstant = (day: string, minute: number) => new Date(Date.parse(`${day}T00:00:00Z`) - SHIFT + minute * 60_000).toISOString();

export function addMonths(month: string, n: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
/** The days of a month ("2027-01"), with empty places before the first so that every week starts on Sunday. */
export function monthDays(month: string): (string | null)[] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return [...Array<null>(first.getUTCDay()).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
}

/** One window for the chosen days; no days means every day, no times means all day. */
export interface Window { days: number[]; start: number | null; end: number | null }
export const windowProblem = ({ start, end }: Window): string | null =>
  (start === null) !== (end === null) ? 'Choose both a start and an end time, or leave both empty for all day.'
    : start !== null && start % DAY === end! % DAY ? 'The start and end time are the same. Leave both empty for all day.' : null;

/** The rows that the server keeps, one weekday each. The same as lib/offer-schedule.ts of the website; a test compares them. */
export function windowRows({ days, start, end }: Window): Hours[] {
  if (start === null || end === null) return days.map((dayOfWeek) => ({ dayOfWeek, startMin: 0, endMin: DAY }));
  const to = end % DAY;
  return (days.length ? days : ALL).flatMap((dayOfWeek) =>
    to > start ? [{ dayOfWeek, startMin: start, endMin: to }]
      : to === 0 ? [{ dayOfWeek, startMin: start, endMin: DAY }]
        : [{ dayOfWeek, startMin: start, endMin: DAY }, { dayOfWeek: (dayOfWeek + 1) % 7, startMin: 0, endMin: to }]);
}
export function rowsWindow(rows: Hours[]): Window {
  const days = (list: Hours[]) => [...new Set(list.map((r) => r.dayOfWeek))].sort((a, b) => a - b);
  const mornings = rows.filter((r) => r.startMin === 0 && r.endMin < DAY);
  const evenings = rows.filter((r) => r.startMin > 0 && r.endMin === DAY);
  const first = rows[0];
  if (!first) return { days: [], start: null, end: null };
  if (mornings.length && evenings.length) return { days: days(evenings), start: evenings[0]!.startMin, end: mornings[0]!.endMin };
  if (first.startMin === 0 && first.endMin === DAY) return { days: days(rows), start: null, end: null };
  return { days: days(rows), start: first.startMin, end: first.endMin };
}

export function inHours(rows: Hours[], now: number): boolean {
  const t = indiaTime(now);
  return rows.length === 0 || rows.some((r) => r.dayOfWeek === t.dayOfWeek && t.minute >= r.startMin && t.minute < r.endMin);
}
/** The same hours of several days together, in the order of the week. */
export function byHours(rows: Hours[]): { days: number[]; startMin: number; endMin: number }[] {
  const out = new Map<string, { days: number[]; startMin: number; endMin: number }>();
  for (const r of [...rows].sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMin - b.startMin)) {
    const key = `${r.startMin}-${r.endMin}`;
    const w = out.get(key) ?? { days: [], startMin: r.startMin, endMin: r.endMin };
    if (!w.days.includes(r.dayOfWeek)) w.days.push(r.dayOfWeek);
    out.set(key, w);
  }
  return [...out.values()];
}
