'use client';
import { useEffect, useState } from 'react';

/** Re-render every second while `on`; the time already corrected to the server's clock. */
export function useNow(skew: number, on = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now + skew;
}

export const msLeft = (expiresAt: string, now: number) => Math.max(0, Date.parse(expiresAt) - now);

/** "9:05", or "1:02:00" for the long links of scheduled orders. */
export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
