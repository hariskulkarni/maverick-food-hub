/** The decisions of the app lock. Imports nothing, so that the tests of apps/web can run them. */

export const PIN_LENGTH = 6;
export const MIN_DOTS = 5;
/** After this many wrong tries the saved login is gone. */
export const MAX_TRIES = 8;
export type Delay = 0 | 1 | 5 | 15;

/** `elapsed`: ms since the phone started. `boot`: the number of that start. Neither follows the date settings. */
export interface Clock { elapsed: number; boot: number }
export interface Tries extends Clock { n: number }

/**
 * The lock when the app starts. `lost`: one was chosen, but the phone cannot read it. The store answers that with an
 * error or with null, so null alone does not mean that there never was one: `marked` tells the two apart.
 */
export function startLock<T>(read: () => T | null, marked: boolean): { lock: T | null; lost: boolean } {
  const attempt = () => { try { return read(); } catch { return undefined; } };
  const found = attempt() ?? attempt(); // the Keystore of a busy phone may fail once
  return { lock: found ?? null, lost: !found && (found === undefined || marked) };
}

/** One digit or two, a step that stays the same (123456, 987654, 246802), a part that repeats (123123, 121212) or pairs in a row (112233). */
export function easyPin(pin: string): boolean {
  const d = [...pin].map(Number);
  const steps = (list: number[]) => new Set(list.slice(1).map((x, i) => (x - list[i] + 10) % 10)).size;
  return new Set(d).size <= 2 || steps(d) === 1 || pin.slice(0, 3) === pin.slice(3)
    || (d[0] === d[1] && d[2] === d[3] && d[4] === d[5] && steps([d[0], d[2], d[4]]) === 1);
}

/** Dots are 0 to 8, row by row. A line over a free dot takes it along, as on the lock screen of Android. */
export function joinDot(path: number[], dot: number): number[] {
  'worklet';
  if (path.includes(dot)) return path;
  const last = path[path.length - 1];
  if (last === undefined) return [dot];
  const middle = (last + dot) / 2;
  const straight = Number.isInteger(middle) && Math.abs((last % 3) - (dot % 3)) !== 1 && Math.abs(Math.floor(last / 3) - Math.floor(dot / 3)) !== 1;
  return straight && !path.includes(middle) ? [...path, middle, dot] : [...path, dot];
}

const S = 1000;
const WAIT = [0, 0, 0, 30 * S, 60 * S, 300 * S, 900 * S, 3600 * S];

/** Time that has passed since `from`. After a restart only the time since then counts, so restarting never shortens a wait. */
const passed = (from: Clock, now: Clock) => now.elapsed - (now.boot === from.boot && now.elapsed >= from.elapsed ? from.elapsed : 0);

export const waitLeft = (t: Tries | null, now: Clock) => (t ? Math.max(0, (WAIT[t.n] ?? WAIT[WAIT.length - 1]) - passed(t, now)) : 0);
/** Written down before a try is checked, so that closing the app in between does not make it free. */
export const nextTry = (t: Tries | null, now: Clock): Tries => ({ n: (t?.n ?? 0) + 1, elapsed: now.elapsed, boot: now.boot });
/** `left`: when the app left the front. */
export const mustLock = (left: Clock | null, now: Clock, delay: Delay) => !!left && passed(left, now) >= delay * 60 * S;
