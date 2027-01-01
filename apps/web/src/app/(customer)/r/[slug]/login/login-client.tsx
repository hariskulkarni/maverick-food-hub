'use client';
/**
 * Per-restaurant customer sign-in (phone OTP, plus Google when configured).
 *
 * The tenant context (restaurant `slug`) is already decided by the URL, so
 * unlike `/login` we don't show role tiles — this form is exclusively the
 * customer path. After a successful verify we hard-navigate back to
 * `/r/<slug>` so the menu page reloads with the customer header.
 */
import { useEffect, useState } from 'react';
import { signIn } from 'next-auth/react';
import { toast } from 'sonner';
import { CustomerPhoneFlow } from '@/components/auth/customer/customer-phone-flow';
import { OTP_LENGTH, isValidIndianMobile } from '@/lib/customer-auth';
import { CodeSendError, resendCodeOnWhatsApp, sendLoginCode, signInWithCode, type SentCode } from '@/lib/login-code';
import { welcomeUrl } from '@/lib/onboarding';

export function CustomerLoginClient({ slug, googleEnabled = false }: { slug: string; googleEnabled?: boolean }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpLength, setOtpLength] = useState(OTP_LENGTH);
  const [codeVia, setCodeVia] = useState<SentCode['via']>('server');
  const [whatsapp, setWhatsapp] = useState<SentCode['whatsapp']>();
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Mirror the server's 45s resend cooldown so the button explains itself.
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (resendAt <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [resendAt]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  async function sendOtp(onWhatsApp = false) {
    if (!isValidIndianMobile(phone)) {
      return setError('Enter your 10-digit mobile number.');
    }
    setError(null);
    setBusy(true);
    try {
      const sent = await (onWhatsApp ? resendCodeOnWhatsApp() : sendLoginCode(phone));
      setCodeVia(sent.via);
      setWhatsapp(sent.whatsapp);
      setOtpLength(sent.length);
      setDevCode(sent.devCode);
      setResendAt(Date.now() + 45_000);
      setNow(Date.now());
      setOtpSent(true);
      toast.success(sent.devCode ? `Test code: ${sent.devCode}` : 'OTP sent');
    } catch (e) {
      if (e instanceof CodeSendError && e.retryAfterSeconds > 0) {
        setResendAt(Date.now() + e.retryAfterSeconds * 1000);
        setNow(Date.now());
      }
      setError((e as Error).message);
    } finally { setBusy(false); }
  }

  async function verifyOtp(typed?: string) {
    setBusy(true);
    try {
      // Auto-submit passes the full code: `code` state is one keystroke behind then.
      const problem = await signInWithCode(codeVia, phone, typed ?? code);
      if (problem) return setError(problem);
      // Hard-navigate (via /welcome, which onboards brand-new customers) back to
      // the restaurant page so the layout/header re-renders signed in.
      window.location.href = welcomeUrl(`/r/${slug}`);
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <CustomerPhoneFlow
      step={otpSent ? 'otp' : 'phone'}
      phone={phone}
      onPhoneChange={(v) => { setPhone(v); setError(null); }}
      code={code}
      otpLength={otpLength}
      onCodeChange={(v) => { setCode(v); setError(null); }}
      busy={busy}
      error={error}
      devCode={devCode}
      resendIn={resendIn}
      onSendOtp={() => { void sendOtp(); }}
      onVerify={(c) => { void verifyOtp(c); }}
      onResend={() => { setCode(''); void sendOtp(); }}
      whatsapp={whatsapp}
      onWhatsApp={() => { setCode(''); void sendOtp(true); }}
      onChangeNumber={() => { setOtpSent(false); setCode(''); setDevCode(null); setError(null); }}
      googleEnabled={googleEnabled}
      onGoogle={() => { void signIn('google', { callbackUrl: welcomeUrl(`/r/${slug}`) }); }}
    />
  );
}
