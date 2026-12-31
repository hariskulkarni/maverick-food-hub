'use client';
import { useCallback, useEffect, useState } from 'react';
import { audioContext } from '@/lib/audio-cues';

/** Same key as before these settings, so a screen that was muted stays muted. */
const MUTE_KEY = 'notif-sound-kitchen.mp3';

/**
 * This screen's own sound state: on or off (kept on the device), and whether the
 * browser is still blocking sound because nobody has touched the page yet.
 */
export function useKitchenSound() {
  const [enabled, setEnabledState] = useState(true);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(MUTE_KEY);
      if (stored != null) setEnabledState(stored === '1');
    } catch { /* storage may be disabled */ }

    const c = audioContext();
    if (!c) return;
    const sync = () => setBlocked(c.state !== 'running');
    // Any touch or key unlocks it, and wakes it again after an iPad was interrupted by a call.
    const unlock = () => { if (c.state !== 'running') c.resume().catch(() => {}); };
    sync();
    c.addEventListener('statechange', sync);
    window.addEventListener('click', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      c.removeEventListener('statechange', sync);
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    try { window.localStorage.setItem(MUTE_KEY, next ? '1' : '0'); } catch { /* best-effort */ }
  }, []);

  return { enabled, setEnabled, blocked };
}
