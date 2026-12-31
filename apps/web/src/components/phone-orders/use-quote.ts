'use client';
import { useEffect, useRef, useState } from 'react';
import type { PhoneOrderQuote, PhoneOrderQuoteInput } from '@/lib/phone-order';
import { useStaff } from './staff';

export interface QuoteState {
  /** The last price, kept on screen while a newer one is on its way. */
  quote: PhoneOrderQuote | null;
  /** True until `quote` belongs to what is on the screen now. */
  updating: boolean;
  error: string | null;
  retry: () => void;
}

/** The server's price for the draft, asked again a moment after each change. */
export function useQuote(input: PhoneOrderQuoteInput | null): QuoteState {
  const { call } = useStaff();
  const key = input && JSON.stringify(input);
  const [got, setGot] = useState<{ key: string; quote: PhoneOrderQuote } | null>(null);
  const [failed, setFailed] = useState<{ key: string; error: string } | null>(null);
  const [tries, setTries] = useState(0);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    if (!key) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      const r = await call<PhoneOrderQuote>('/api/admin/phone-orders/quote', { body: latest.current, signal: stop.signal });
      if (stop.signal.aborted) return;
      if (r.ok) { setGot({ key, quote: r.data }); setFailed(null); } else setFailed({ key, error: r.error });
    }, 300);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [call, key, tries]);

  const error = failed && failed.key === key ? failed.error : null;
  return {
    quote: key ? got?.quote ?? null : null,
    updating: !!key && got?.key !== key && !error,
    error,
    retry: () => { setFailed(null); setTries((n) => n + 1); },
  };
}
