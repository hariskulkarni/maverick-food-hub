import { useEffect, useState } from 'react';
import { confirmOwner } from '@/lib/app-lock';
import type { useLoad } from '@/lib/use-load';

export function useDebounced<T>(value: T, ms = 350): T {
  const [late, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return late;
}

/** A list keeps its rows while the next filter or page loads (`busy`), and never shows the old rows after that failed. */
export function useKept<T>(load: ReturnType<typeof useLoad<T>>) {
  const [last, setLast] = useState(load.data);
  if (load.data !== undefined && load.data !== last) setLast(load.data);
  const data = load.data ?? (load.error ? undefined : last);
  return { ...load, data, loading: load.loading && data === undefined, busy: load.data === undefined && !load.error };
}

/** A fresh unlock. Resolves to null when it was given, else to what to tell the person ('' when they closed it). */
export const confirmIdentity = confirmOwner;
