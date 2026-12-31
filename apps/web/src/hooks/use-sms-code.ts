'use client';
import { useEffect, useRef } from 'react';
import { codeInText } from '@/lib/customer-auth';
import { smsCodeListening, smsCodeTaken, stopListeningForSmsCode } from '@/lib/sms-code';

/** While a code is awaited, hand over the one the browser read from the text message (see lib/sms-code.ts). */
export function useSmsCode(onCode: (code: string) => void, { waiting, length }: { waiting: boolean; length: number }) {
  const latest = useRef(onCode);
  useEffect(() => { latest.current = onCode; });
  useEffect(() => {
    const listening = waiting ? smsCodeListening() : null;
    if (!listening) return;
    let here = true;
    void listening.code.then((text) => {
      const code = codeInText(text, length);
      if (!here || !code) return;
      smsCodeTaken(listening);
      latest.current(code);
    });
    return () => { here = false; };
  }, [waiting, length]);
  useEffect(() => stopListeningForSmsCode, []);
}
