/**
 * Send and check a customer's sign-in code, for /login and the restaurant login pages.
 * The MSG91 widget does both when it is configured; otherwise our own server does.
 */
import { signIn } from 'next-auth/react';
import { OTP_LENGTH } from './customer-auth';
import { listenForSmsCode } from './sms-code';
import { loadMsg91Widget, msg91Enabled, resendWidgetOtpOnWhatsApp, sendWidgetOtp, toMsg91Identifier, verifyWidgetOtp, widgetHasWhatsApp, widgetOtpLength } from './msg91-otp';

export interface SentCode {
  via: 'widget' | 'server';
  length: number;
  /** Test accounts only: the code to show on screen. */
  devCode: string | null;
  /** Can the code be sent again on WhatsApp, or was it just sent there? */
  whatsapp?: 'available' | 'sent';
}

export class CodeSendError extends Error {
  constructor(message: string, public retryAfterSeconds = 0) { super(message); }
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Text a code through the MSG91 widget. */
export async function sendWidgetCode(phone: string): Promise<SentCode> {
  await loadMsg91Widget();
  listenForSmsCode();
  await sendWidgetOtp(toMsg91Identifier(phone));
  return { via: 'widget', length: widgetOtpLength(), devCode: null, whatsapp: widgetHasWhatsApp() ? 'available' : undefined };
}

export async function sendLoginCode(phone: string): Promise<SentCode> {
  if (msg91Enabled) {
    // Pre-launch test accounts get a built-in code shown on screen; the
    // probe issues nothing for any other number.
    const probe = await post('/api/auth/otp/test-account', { phone })
      .then(async (res) => ({ ok: res.ok, data: await res.json() }))
      .catch(() => null);
    if (!probe?.data?.testAccount) return sendWidgetCode(phone);
    if (!probe.ok) throw new CodeSendError(probe.data.error || 'Could not issue the code. Please try again.', Number(probe.data.retryAfter) || 0);
    return { via: 'server', length: OTP_LENGTH, devCode: probe.data.devCode ?? null };
  }
  listenForSmsCode();
  const r = await post('/api/auth/otp', { phone });
  const data = await r.json();
  if (!r.ok) throw new CodeSendError(data?.error || 'Could not send the code. Please try again.', Number(data?.retryAfter) || 0);
  return { via: 'server', length: OTP_LENGTH, devCode: data.devCode ?? null };
}

/** Send the last widget code again, on WhatsApp. Only when sending it said WhatsApp is available. */
export async function resendCodeOnWhatsApp(): Promise<SentCode> {
  await resendWidgetOtpOnWhatsApp();
  return { via: 'widget', length: widgetOtpLength(), devCode: null, whatsapp: 'sent' };
}

/** Sign in with the typed code. Resolves with an error to show, or null once signed in. */
export async function signInWithCode(via: SentCode['via'], phone: string, code: string): Promise<string | null> {
  if (via === 'widget') {
    // The widget checks the code and hands back a signed token, which the server confirms with MSG91.
    const accessToken = await verifyWidgetOtp(code);
    const r = await signIn('msg91-widget', { accessToken, phone, redirect: false });
    return r?.error ? 'Sign-in failed. Please try again.' : null;
  }
  const r = await signIn('phone-otp', { phone, code, purpose: 'login', redirect: false });
  return r?.error ? 'That code is wrong or has expired. Check it, or tap Resend code.' : null;
}
