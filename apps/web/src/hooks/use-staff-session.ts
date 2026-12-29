'use client';
import { useCallback, useEffect, useRef } from 'react';

/** Well inside the 8 h session (server/auth.config.ts). */
const RENEW_EVERY_MS = 15 * 60_000;

/**
 * For boards left open all shift. Only GET /api/auth/session re-issues the login
 * cookie (route handlers and middleware merely read it), so call it on a timer.
 * If the session has ended anyway, reload: the page then redirects to /login
 * instead of looking open while no orders arrive.
 *
 * Returns a callback to give every poll's HTTP status to.
 */
export function useStaffSession(): (status: number) => void {
  useEffect(() => {
    const renew = () => { fetch('/api/auth/session', { cache: 'no-store' }).catch(() => {}); };
    renew();
    const id = setInterval(renew, RENEW_EVERY_MS);
    return () => clearInterval(id);
  }, []);

  const misses = useRef(0);
  return useCallback((status: number) => {
    misses.current = status === 401 ? misses.current + 1 : 0;
    // Twice in a row: one 401 can be a database blip, with the session still good.
    if (misses.current === 2) window.location.reload();
  }, []);
}
