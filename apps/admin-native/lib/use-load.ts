import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { api, ApiError } from './api';
import { isLive, onChange, restartLive } from './live';

export { changed } from './live';

/** Last good answers, so a screen opens with data and not with a spinner. Memory only; `clearLoads` runs at sign-out. */
const kept = new Map<string, { data: unknown; at: number }>();
/** Requests on their way, one for each path. `next` is the one that follows it. */
interface Asked { at: number; now: Promise<unknown>; next?: Promise<unknown> }
const asked = new Map<string, Asked>();
/** Counts sign-outs and restaurant switches: an answer from before the last one is for somebody else. */
let round = 0;
export function clearLoads() {
  kept.clear();
  asked.clear();
  round++;
  restartLive();
}

/** `since`: when something changed. A request on its way from before that may bring the old state, so one more follows it. */
function ask(path: string, since: number): Promise<unknown> {
  const going = asked.get(path);
  if (going) return going.at < since ? (going.next ??= going.now.then(() => send(path), () => send(path))) : going.now;
  return send(path);
}
function send(path: string): Promise<unknown> {
  const mine: Asked = { at: Date.now(), now: api(path) };
  asked.set(path, mine);
  const done = () => { if (asked.get(path) === mine && !mine.next) asked.delete(path); };
  mine.now.then(done, done);
  return mine.now;
}

/** What a screen can wait for. The server has the same list in server/realtime.ts. */
export type Topic = 'orders' | 'riders' | 'approvals' | 'support' | 'bookings' | 'phone' | 'messages' | 'menu' | 'money';

/**
 * Loads `path` when the screen comes to the front, on pull-to-refresh, every `everyMs` while it is in front, and about a
 * second after a change of one of the topics in `on`. Give a form neither: new data would replace what somebody types.
 * `data` keeps the last good answer when a refresh fails; `error` then says so, and `at` says how old the data is.
 */
export function useLoad<T>(path: string | null, { everyMs, on }: { everyMs?: number; on?: Topic | Topic[] } = {}) {
  const [state, set] = useState<{ path: string | null; data?: T; at?: number; error?: ApiError }>(() => ({ path, ...(path ? (kept.get(path) as { data: T; at: number } | undefined) : undefined) }));
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(path);
  useEffect(() => { latest.current = path; }, [path]);

  const load = useCallback(async (since = 0) => {
    if (!path) return;
    const mine = round;
    try {
      const data = (await ask(path, since)) as T;
      if (mine !== round) return;
      kept.set(path, { data, at: Date.now() });
      if (latest.current === path) set({ path, data, at: Date.now() });
    } catch (e) {
      if (mine !== round) return;
      const error = e instanceof ApiError ? e : new ApiError(0, String(e));
      if (latest.current === path) set((s) => ({ ...(s.path === path ? s : { path }), error }));
    }
  }, [path]);
  const reload = useCallback(() => load(Date.now()), [load]);

  const topics = on ? [on].flat().join() : '';
  useFocusEffect(useCallback(() => {
    void load();
    let last = Date.now();
    const timer = everyMs ? setInterval(() => {
      // With the feed running the timer is only a safety net, and half as often is enough.
      if (AppState.currentState !== 'active' || (topics && isLive() && Date.now() - last < Math.max(29_000, 2 * everyMs - 1000))) return;
      last = Date.now();
      void load();
    }, everyMs) : undefined;
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void load(); });
    const off = topics ? onChange(topics.split(',') as Topic[], (since) => { last = Date.now(); void load(since); }) : undefined;
    return () => { clearInterval(timer); sub.remove(); off?.(); };
  }, [load, everyMs, topics]));

  const refresh = useCallback(async () => { setRefreshing(true); await reload(); setRefreshing(false); }, [reload]);
  const mine = state.path === path ? state : ({ path, ...(path ? kept.get(path) : undefined) } as typeof state);
  /** For an optimistic change; call `reload` after the server answered. */
  const mutate = useCallback((f: (d: T) => T) => set((s) => (s.data === undefined ? s : { ...s, data: f(s.data) })), []);
  return { data: mine.data, at: mine.at, error: mine.error, loading: mine.data === undefined && !mine.error, refreshing, refresh, reload, mutate };
}
