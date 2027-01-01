'use client';
import { useEffect, useRef } from 'react';

/** What was copied before the code screen opened is not this code; a code already in the boxes was pasted there. */
export function isNewCode(text: string, { seen, entered, length }: { seen?: string; entered: string; length: number }) {
  return text !== (seen ?? (entered || text)) && text.length === length && /^\d+$/.test(text);
}

/**
 * While a code is awaited, hand over one copied from the message ("Copy code" in the notification or in WhatsApp).
 * Only where the person already let this site read the clipboard, which "Paste code" asks for, and only a text that is
 * a code and nothing else. Copying from a notification fires no event on the page, so it has to look.
 */
export function useCopiedCode(
  onCode: (code: string) => void,
  { waiting, length, entered }: { waiting: boolean; length: number; entered: string },
) {
  const latest = useRef({ onCode, entered });
  useEffect(() => { latest.current = { onCode, entered }; });
  const seen = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!waiting || !navigator.clipboard?.readText) return;
    let here = true;
    const timer = setInterval(async () => {
      try {
        if (!document.hasFocus()) return;
        const { state } = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName });
        if (state !== 'granted') return;
        const text = (await navigator.clipboard.readText()).trim();
        if (!here) return;
        const fresh = isNewCode(text, { seen: seen.current, entered: latest.current.entered, length });
        seen.current = text;
        if (fresh) latest.current.onCode(text);
      } catch {
        // This browser does not let a page look: "Paste code" and typing still work.
      }
    }, 1000);
    return () => { here = false; clearInterval(timer); };
  }, [waiting, length]);
}
