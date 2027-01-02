/** Digits in a rider login code. Asked for by `api.requestOtp`, so the server sends the same length. */
export const CODE_LENGTH = 4;

/** The login code in a message. `only`: the text must be the code and nothing else, as "Copy code" gives it. */
export function codeIn(text: string | null | undefined, only = false): string | null {
  const found = (only ? /^\s*(\d{4})\s*$/ : /(?<![\d.,])(\d{4})(?![\d]|[.,]\d)/).exec(text ?? '');
  return found ? found[1]! : null;
}

/** The 10 digits of an Indian mobile number, also from a pasted "+91 98765 43210" or "098765…". */
export function nationalDigits(typed: string): string {
  let d = typed.replace(/\D/g, '');
  if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
  else if (d.length > 10 && d.startsWith('0')) d = d.slice(1);
  return d.slice(0, 10);
}

/** Seconds before the server sends another code to the same number. */
export const RESEND_WAIT_S = 50;
/** Seconds without a code after which the code screen explains why there may be none. */
export const NO_CODE_AFTER_S = 30;

/** What to tell the rider when asking for a code failed. `said`: the sentence of the server. 0: no answer at all. */
export function sendCodeError(status: number, said: string): string {
  if (status === 0) return 'No answer from Flavrly. Check your internet connection and try again.';
  if (status >= 500) return 'We could not send the code just now. This is a fault on our side, not your number. Wait a minute and try again.';
  // Only a code for programs, no sentence.
  if (status === 429 && /^[a-z0-9_-]+$/.test(said)) return 'Too many attempts. Wait a minute and try again.';
  return said;
}
