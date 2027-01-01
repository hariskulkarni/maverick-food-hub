/** Offer hours: what the editor shows, and the rows `offers.ts` reads (one weekday each, start before end). */
export type ScheduleRow = { dayOfWeek: number; startMin: number; endMin: number };
export type Hours = { days: number[]; start: string; end: string }; // 'HH:mm' or ''

const DAY = 1440;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

function toMin(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
const toTime = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** No days means every day, no times means all day, and an end before the start runs into the next morning. */
export function hoursToRows({ days, start, end }: Hours): { rows: ScheduleRow[] } | { error: string } {
  if (!start && !end) return { rows: days.map((dayOfWeek) => ({ dayOfWeek, startMin: 0, endMin: DAY })) };
  const from = toMin(start);
  const to = toMin(end);
  if (from === null || to === null) return { error: 'Choose both a start and an end time, or leave both empty for all day.' };
  if (from === to) return { error: 'The start and end time are the same. Leave both empty for all day.' };
  return {
    rows: (days.length ? days : ALL_DAYS).flatMap((dayOfWeek) =>
      to > from ? [{ dayOfWeek, startMin: from, endMin: to }]
        : to === 0 ? [{ dayOfWeek, startMin: from, endMin: DAY }]
          : [{ dayOfWeek, startMin: from, endMin: DAY }, { dayOfWeek: (dayOfWeek + 1) % 7, startMin: 0, endMin: to }]),
  };
}

export function rowsToHours(rows: ScheduleRow[]): Hours {
  const days = (list: ScheduleRow[]) => [...new Set(list.map((r) => r.dayOfWeek))].sort((a, b) => a - b);
  const mornings = rows.filter((r) => r.startMin === 0 && r.endMin < DAY);
  const evenings = rows.filter((r) => r.startMin > 0 && r.endMin === DAY);
  const first = rows[0];
  if (!first) return { days: [], start: '', end: '' };
  if (mornings.length && evenings.length) return { days: days(evenings), start: toTime(evenings[0]!.startMin), end: toTime(mornings[0]!.endMin) };
  if (first.startMin === 0 && first.endMin === DAY) return { days: days(rows), start: '', end: '' };
  return { days: days(rows), start: toTime(first.startMin), end: toTime(first.endMin) };
}
