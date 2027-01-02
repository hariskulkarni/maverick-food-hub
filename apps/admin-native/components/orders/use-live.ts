import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { API_BASE, USER_AGENT } from '@/lib/api';

/**
 * Calls `onEvent` soon after something happens on a live channel of the server (/api/events), while the screen is in
 * front. Events say only that something changed, so several close together become one call. Without the feed nothing
 * breaks: the screen's own 15-second refresh goes on.
 */
export function useLive(channel: string | null | undefined, onEvent: () => void) {
  const latest = useRef(onEvent);
  useEffect(() => { latest.current = onEvent; }, [onEvent]);

  useFocusEffect(useCallback(() => {
    if (!channel) return;
    let ctl: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let soon: ReturnType<typeof setTimeout> | undefined;
    let fails = 0;

    const listen = async () => {
      const mine = (ctl = new AbortController());
      try {
        const res = await fetch(`${API_BASE}/api/events?channel=${encodeURIComponent(channel)}`, {
          credentials: 'include', headers: { Accept: 'text/event-stream', 'User-Agent': USER_AGENT }, signal: mine.signal,
        });
        if ([401, 403].includes(res.status)) return; // not for this account: asking again changes nothing
        const reader = res.ok ? res.body?.getReader() : undefined;
        if (!reader) throw new Error('no stream');
        const text = new TextDecoder();
        let line = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          fails = 0;
          const lines = (line + text.decode(value, { stream: true })).split('\n');
          line = lines.pop() ?? '';
          if (lines.some((l) => l.startsWith('data:'))) { clearTimeout(soon); soon = setTimeout(() => latest.current(), 300); }
        }
      } catch { /* offline, or stopped below */ }
      if (ctl === mine && !mine.signal.aborted) retry = setTimeout(() => void listen(), Math.min(60_000, 2000 * 2 ** fails++));
    };
    const stop = () => { ctl?.abort(); ctl = null; clearTimeout(retry); };
    if (AppState.currentState === 'active') void listen();
    const sub = AppState.addEventListener('change', (s) => { if (s !== 'active') stop(); else if (!ctl) void listen(); });
    return () => { stop(); clearTimeout(soon); sub.remove(); };
  }, [channel]));
}
