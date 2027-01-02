import { useEffect, useState } from 'react';
import * as LocalAuthentication from 'expo-local-authentication';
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

/** Asks for the fingerprint, face or screen lock of the phone. Resolves to null when it was given, else to what to tell the person ('' when they closed it). */
export async function confirmIdentity(promptMessage: string): Promise<string | null> {
  if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return 'Set a screen lock on this phone first. It protects decisions about money and access.';
  const r = await LocalAuthentication.authenticateAsync({ promptMessage });
  return r.success ? null : ['user_cancel', 'system_cancel', 'app_cancel'].includes(r.error) ? '' : 'The phone did not confirm that it is you. Try again.';
}
