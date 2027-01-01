/**
 * Fills in the login code by itself on Android: from the text message after the rider taps Allow, or after "Copy code"
 * in WhatsApp (no app may read WhatsApp messages). On iPhone the keyboard offers the code from the text message.
 */
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { requireOptionalNativeModule, type NativeModule } from 'expo';
import { codeIn } from './code-in';

declare class LoginCodeModule extends NativeModule<{ onText: (e: { text: string }) => void }> {
  listen(): void;
  stop(): void;
  copiedSince(ms: number): string | null;
}
const native = requireOptionalNativeModule<LoginCodeModule>('LoginCode');

let askedAt = 0;
/** Call just before a code is requested, so that a fast message is not missed. */
export function expectLoginCode() {
  askedAt = Date.now();
  try {
    native?.listen();
  } catch {
    // No Google Play services: the code can still be typed.
  }
}

/** No code is coming: the request failed. */
export const stopLoginCode = () => native?.stop();

/** Android with this native part: the phone will ask to read the message. */
export const canReadLoginCode = !!native;

export function useLoginCode(onCode: (code: string) => void) {
  const latest = useRef(onCode);
  useEffect(() => {
    latest.current = onCode;
  });
  useEffect(() => {
    if (!native) return;
    const text = native.addListener('onText', (e) => {
      const code = codeIn(e.text);
      if (code) latest.current(code);
      else native.listen(); // a message about something else
    });
    let used: string | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const app = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      // Android lets an app read the clipboard only once its window has the focus.
      clearTimeout(timer);
      timer = setTimeout(() => {
        const code = codeIn(native.copiedSince(askedAt), true);
        if (!code || code === used) return;
        used = code;
        latest.current(code);
      }, 300);
    });
    return () => {
      clearTimeout(timer);
      text.remove();
      app.remove();
      native.stop();
    };
  }, []);
}
