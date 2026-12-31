'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PhoneOrderRow } from '@/lib/phone-order';
import { useSSE } from '@/hooks/use-sse';
import { useStaffSession } from '@/hooks/use-staff-session';
import type { Call } from './api';
import { newlyPaid } from './draft';

const POLL_MS = 10_000;

/** Open phone orders and today's: live events for speed, a poll every 10 s so nothing is missed. Without a channel, only the poll. */
export function usePhoneOrders(call: Call, channel: string | null, onPaid: (rows: PhoneOrderRow[]) => void) {
  const [rows, setRows] = useState<PhoneOrderRow[] | null>(null);
  const [skew, setSkew] = useState(0);
  /** When the list was last fetched; `error` is set while newer tries fail. */
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const report = useStaffSession();
  const paid = useRef(onPaid);
  paid.current = onPaid;
  const stages = useRef<Map<string, string> | null>(null);
  const asked = useRef(0);
  const shown = useRef(0);

  const refresh = useCallback(async () => {
    const turn = ++asked.current;
    const r = await call<{ rows: PhoneOrderRow[] }>('/api/admin/phone-orders');
    if (turn < shown.current) return; // a newer answer is already on screen
    shown.current = turn;
    if (r.ok) report(200);
    else if (r.status) report(r.status);
    if (!r.ok) return setError(r.error);
    const news = newlyPaid(stages.current, r.data.rows);
    stages.current = new Map(r.data.rows.map((x) => [x.id, x.stage]));
    setRows(r.data.rows);
    setSkew(r.skew);
    setSyncedAt(Date.now());
    setError(null);
    if (news.length) paid.current(news);
  }, [call, report]);

  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, POLL_MS);
    const again = () => { if (document.visibilityState === 'visible') void refresh(); };
    const lost = () => setError('No internet connection.');
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    window.addEventListener('offline', lost);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', again);
      window.removeEventListener('offline', lost);
    };
  }, [refresh]);

  useSSE(channel, { onMessage: () => void refresh() });

  return { rows, skew, syncedAt, error, refresh };
}
