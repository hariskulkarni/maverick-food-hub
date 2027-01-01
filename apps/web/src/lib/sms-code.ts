/**
 * Chrome on Android reads a code from a text message (WebOTP) only when it was already listening as the message was
 * sent, so listening starts with the request for a code and the code screen picks the result up. Chrome asks the
 * person first, and only offers texts whose last line is "@<this site> #<code>". Other browsers: nothing happens here,
 * and autocomplete="one-time-code" lets the keyboard offer the code.
 */
type Listening = { stop: AbortController; code: Promise<string | null> };
let current: Listening | null = null;

/** Call just before asking for a code to be sent. Replaces an earlier wait. */
export function listenForSmsCode(): Listening | null {
  stopListeningForSmsCode();
  if (typeof window === 'undefined' || !('OTPCredential' in window)) return null;
  const stop = new AbortController();
  const code = navigator.credentials
    .get({ otp: { transport: ['sms'] }, signal: stop.signal } as CredentialRequestOptions)
    .then((c) => (c as { code?: string } | null)?.code ?? null)
    .catch(() => null); // declined, timed out or stopped: the code can still be typed
  return (current = { stop, code });
}

export const smsCodeListening = () => current ?? listenForSmsCode();

/** The code was used: the next wait starts afresh. */
export function smsCodeTaken(l: Listening) {
  if (current === l) current = null;
}

export function stopListeningForSmsCode() {
  current?.stop.abort();
  current = null;
}
