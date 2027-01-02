/** Times as the staff website shows them: India time. */
const tz = 'Asia/Kolkata';
export const clock = (d: string | Date) => new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(d));
export const day = (d: string | Date) => new Intl.DateTimeFormat('en-IN', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d));
export function ago(d: string | Date, now = Date.now()) {
  const m = Math.max(0, Math.round((now - new Date(d).getTime()) / 60_000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
}
