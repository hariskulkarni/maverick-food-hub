/**
 * Chrome on Android reads a code from a text message (WebOTP) only when it was already listening as the message was
 * sent, so listening starts with the request for a code and the code screen picks the result up. Chrome asks the
 * person first, then throws the text away unless its last line is "@<this site> #<code>". Other browsers: nothing
 * happens here, and autocomplete="one-time-code" lets the keyboard offer the code.
 */
/** Off until the text message carries that line: asking would be pointless, and it covers the message's copy button. */
const TEXT_NAMES_SITE = process.env.NEXT_PUBLIC_OTP_SMS_NAMES_SITE === 'true';
type Listening = { stop: AbortController; code: Promise<string | null> };
let current: Listening | null = null;

/** Call just before asking for a code to be sent. Replaces an earlier wait. */
export function listenForSmsCode(): Listening | null {
  stopListeningForSmsCode();
  if (!TEXT_NAMES_SITE || typeof window === 'undefined' || !('OTPCredential' in window)) return null;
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
