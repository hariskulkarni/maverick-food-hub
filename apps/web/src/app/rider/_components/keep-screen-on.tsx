'use client';
import { useEffect, useState } from 'react';
import { Switch } from '@/components/ui/switch';

/** Keeps the screen on while this page is open. The browser drops the lock when the page is hidden, so it is asked for again. */
export function KeepScreenOn() {
  const [on, setOn] = useState(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported('wakeLock' in navigator), []);
  useEffect(() => {
    if (!on) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const ask = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const got = await navigator.wakeLock.request('screen');
        if (stopped) void got.release();
        else lock = got;
      } catch { if (!stopped) setOn(false); /* refused, for example in battery saver: the switch says so */ }
    };
    void ask();
    document.addEventListener('visibilitychange', ask);
    return () => { stopped = true; document.removeEventListener('visibilitychange', ask); void lock?.release(); };
  }, [on]);
  if (!supported) return null;
  return (
    <label className="mt-3 flex min-h-11 items-center gap-3 border-t pt-3 text-sm">
      <Switch checked={on} onCheckedChange={setOn} />
      <span>Keep the screen on while this page is open</span>
    </label>
  );
}
