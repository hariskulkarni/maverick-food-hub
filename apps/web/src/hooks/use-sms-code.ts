'use client';
import { useEffect, useRef } from 'react';

/** The login code in what the browser read from a text message, or null when it has the wrong length. */
export function smsCode(raw: string | undefined, min: number, max = min): string | null {
  const code = (raw ?? '').replace(/\D/g, '');
  return code.length >= min && code.length <= max ? code : null;
}

/**
 * While a code is awaited, let Chrome on Android read it from the text message (WebOTP). Chrome asks the
 * person first, and only offers texts whose last line is "@<this site> #<code>". Everywhere else this does
 * nothing, and autocomplete="one-time-code" lets the keyboard suggest the code.
 */
export function useSmsCode(onCode: (code: string) => void, { waiting, min, max }: { waiting: boolean; min: number; max?: number }) {
  const latest = useRef(onCode);
  useEffect(() => { latest.current = onCode; });
  useEffect(() => {
    if (!waiting || !('OTPCredential' in window)) return;
    const stop = new AbortController();
    navigator.credentials
      .get({ otp: { transport: ['sms'] }, signal: stop.signal } as CredentialRequestOptions)
      .then((c) => {
        const code = smsCode((c as { code?: string } | null)?.code, min, max);
        if (code && !stop.signal.aborted) latest.current(code);
      })
      .catch(() => {}); // declined, timed out or left the page: the code can still be typed
    return () => stop.abort();
  }, [waiting, min, max]);
}
