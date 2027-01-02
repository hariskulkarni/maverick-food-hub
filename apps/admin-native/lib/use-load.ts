import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { api, ApiError } from './api';

/** Last good answers, so a screen opens with data and not with a spinner. Memory only; `clearLoads` runs at sign-out. */
const kept = new Map<string, { data: unknown; at: number }>();
export const clearLoads = () => kept.clear();

/**
 * Loads `path` when the screen comes to the front, on pull-to-refresh, and every `everyMs` while it is in front.
 * `data` keeps the last good answer when a refresh fails; `error` then says so, and `at` says how old the data is.
 */
export function useLoad<T>(path: string | null, { everyMs }: { everyMs?: number } = {}) {
  const [state, set] = useState<{ path: string | null; data?: T; at?: number; error?: ApiError }>(() => ({ path, ...(path ? (kept.get(path) as { data: T; at: number } | undefined) : undefined) }));
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(path);
  useEffect(() => { latest.current = path; }, [path]);

  const reload = useCallback(async () => {
    if (!path) return;
    try {
      const data = await api<T>(path);
      kept.set(path, { data, at: Date.now() });
      if (latest.current === path) set({ path, data, at: Date.now() });
    } catch (e) {
      const error = e instanceof ApiError ? e : new ApiError(0, String(e));
      if (latest.current === path) set((s) => ({ ...(s.path === path ? s : { path }), error }));
    }
  }, [path]);

  useFocusEffect(useCallback(() => {
    void reload();
    const timer = everyMs ? setInterval(() => { if (AppState.currentState === 'active') void reload(); }, everyMs) : undefined;
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void reload(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [reload, everyMs]));

  const refresh = useCallback(async () => { setRefreshing(true); await reload(); setRefreshing(false); }, [reload]);
  const mine = state.path === path ? state : ({ path, ...(path ? kept.get(path) : undefined) } as typeof state);
  /** For an optimistic change; call `reload` after the server answered. */
  const mutate = useCallback((f: (d: T) => T) => set((s) => (s.data === undefined ? s : { ...s, data: f(s.data) })), []);
  return { data: mine.data, at: mine.at, error: mine.error, loading: mine.data === undefined && !mine.error, refreshing, refresh, reload, mutate };
}
