import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Linking, ScrollView, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Chips, Field, Txt, useFeedback } from '@/components/ui';
import * as alarm from '@/modules/kitchen-alarm';
import { api, ApiError } from '@/lib/api';
import { APP_LANGS, setLang, useLang } from '@/lib/i18n';
import { clearSignInNotice, signInWithPassword, useSession, useSignInNotice } from '@/lib/session';
import { radius, space, useTheme } from '@/lib/theme';

interface Answer {
  ok: boolean; status?: 'change_password' | 'enroll' | 'totp';
  locked?: boolean; retryAfterSeconds?: number; message?: string;
  qr?: string; secret?: string; otpauth?: string;
}
type Step = 'password' | 'new-password' | 'code' | 'recovery-codes';
const post = (path: string, json: unknown) => api<Answer & { recoveryCodes?: string[] }>(`/api/auth/staff/${path}`, { json, anonymous: true });

/** The same steps as the staff website. The password lives in this component only, until the sign-in is done. */
export default function SignIn() {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const { toast } = useFeedback();
  const { reload } = useSession();
  const notice = useSignInNotice();
  const lang = useLang();
  const ringing = alarm.useAlarmState().running;

  const [step, setStep] = useState<Step>('password');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [enroll, setEnroll] = useState<Answer | null>(null);
  const [codes, setCodes] = useState<string[]>([]);

  const go = (to: Step) => { setError(null); setStep(to); };
  const refuse = (text: string) => { setError(text); toast(text, 'danger'); };
  const run = async (f: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await f(); } catch (e) { refuse(e instanceof ApiError ? e.message : 'Flavrly could not do this. Try again.'); } finally { setBusy(false); }
  };
  const locked = (a: Answer) => refuse(`Too many failed attempts. Try again in ${Math.max(1, Math.ceil((a.retryAfterSeconds ?? 0) / 60))} min, or ask a platform super admin to unlock your account.`);

  const check = async (withPassword: string) => {
    const a = await post('precheck', { email: email.trim(), password: withPassword });
    if (a.locked) return locked(a);
    if (!a.ok) return refuse(a.message ?? 'The email or the password is wrong. This app needs a kitchen login. Your restaurant admin finds it under Team.');
    clearSignInNotice();
    setCode('');
    setRecovery(false);
    setEnroll(a.status === 'enroll' ? a : null);
    go(a.status === 'change_password' ? 'new-password' : 'code');
  };

  const changePassword = async () => {
    if (next.length < 12) return refuse('Use at least 12 characters.');
    if (next !== again) return refuse('Passwords do not match.');
    const a = await post('change-password', { email: email.trim(), password, newPassword: next });
    if (a.locked) return locked(a);
    if (!a.ok) { go('password'); return refuse('Your temporary password was not accepted. Ask your restaurant admin for a new one.'); }
    toast('Password updated.');
    setPassword(next);
    setNext('');
    setAgain('');
    go('password');
    await check(next);
  };

  const finish = reload;

  const sendCode = async () => {
    const typed = code.trim();
    if (recovery) {
      if (!/^[A-Za-z2-9]{5}-?[A-Za-z2-9]{5}$/.test(typed)) return refuse('Enter one of your recovery codes, e.g. ABCDE-FGHJK.');
    } else if (!/^\d{6}$/.test(typed)) return refuse('Enter the 6-digit code from Google Authenticator.');
    let fresh = codes;
    if (enroll) {
      const a = await post('enroll', { email: email.trim(), password, code: typed });
      if (!a.ok) return refuse('That code didn’t match. Enter the code that shows now.');
      fresh = a.recoveryCodes ?? [];
      setCodes(fresh); // kept also when the next call fails: the server never shows them again
      setEnroll(null);
    }
    if (!(await signInWithPassword(email.trim(), password, typed))) return refuse('Sign-in failed. Check your code and try again.');
    if (fresh.length) return go('recovery-codes');
    await finish();
  };

  const forgot = async () => {
    if (!/^\S+@\S+$/.test(email.trim())) return refuse('Type your email first.');
    await api('/api/auth/password/request', { json: { email: email.trim() }, anonymous: true });
    toast('If this email has an account, a link to set a new password is on its way to it.', 'info');
  };
  const copy = (text: string) => void Clipboard.setStringAsync(text).then(() => toast('Copied'));

  let body: ReactNode;
  if (step === 'password') {
    body = (
      <>
        <Head title="Sign in" body="For the kitchen. Sign in once, and this tablet stays signed in." />
        {notice ? <Card tone="warning"><Txt v="strong" color="warning" accessibilityLiveRegion="polite">{notice}</Txt></Card> : null}
        {ringing ? <Button kind="outline" icon="notifications-off" title="Stop the alarm on this tablet" onPress={() => alarm.stop()} /> : null}
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" returnKeyType="next" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} autoComplete="current-password" returnKeyType="go" onSubmitEditing={() => void run(() => check(password))} error={error} />
        <Button title={show ? 'Hide password' : 'Show password'} icon={show ? 'eye-off-outline' : 'eye-outline'} kind="plain" onPress={() => setShow(!show)} style={{ alignSelf: 'flex-start', paddingHorizontal: space.sm }} />
        <Button title="Continue" icon="shield-checkmark" onPress={() => void run(() => check(password))} busy={busy} disabled={!email.trim() || !password} />
        <Txt v="small" color="muted">Protected by Google Authenticator. You enter a code next.</Txt>
        <Button title="Forgot password?" kind="plain" onPress={() => void run(forgot)} disabled={busy} />
        <Txt v="small" color="muted">Do you run the restaurant? Use the Flavrly Admin app, or make a kitchen login under Team.</Txt>
      </>
    );
  } else if (step === 'new-password') {
    body = (
      <>
        <Head title="Choose a new password" body="This is a temporary password. Set your own password to continue." />
        <Field label="New password" value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" autoComplete="new-password" maxLength={200} hint="At least 12 characters." />
        <Field label="Confirm new password" value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" autoComplete="new-password" maxLength={200} onSubmitEditing={() => void run(changePassword)} error={error} />
        <Button title="Save & continue" onPress={() => void run(changePassword)} busy={busy} disabled={!next || !again} />
        <Button title="Back" kind="plain" onPress={() => go('password')} disabled={busy} />
      </>
    );
  } else if (step === 'code') {
    body = (
      <>
        {enroll ? (
          <>
            <Head title="Set up Google Authenticator" body="Add Flavrly to Google Authenticator, then enter the 6-digit code it shows." />
            <Card style={{ alignItems: 'center' }}>
              {/* A QR code is read by another phone's camera: always dark on white. */}
              <Image source={{ uri: enroll.qr }} accessibilityLabel="Google Authenticator setup QR code" cachePolicy="none" style={{ width: 176, height: 176, borderRadius: radius.sm, backgroundColor: '#fff' }} />
              <Txt v="small" color="muted" style={{ textAlign: 'center' }}>Is the authenticator on this tablet? Open it here, or copy the key and add it there.</Txt>
              <Txt v="strong" translate="no" selectable style={{ textAlign: 'center', letterSpacing: 1 }}>{enroll.secret}</Txt>
              <View style={{ alignSelf: 'stretch', gap: space.sm }}>
                <Button title="Open my authenticator app" icon="open-outline" kind="soft" onPress={() => void Linking.openURL(enroll.otpauth ?? '').catch(() => toast('There is no authenticator app on this tablet. Install Google Authenticator first.', 'danger'))} />
                <Button title="Copy the key" icon="copy-outline" kind="outline" onPress={() => copy(enroll.secret ?? '')} />
              </View>
            </Card>
          </>
        ) : <Head title="Enter your code" body={recovery ? 'Each recovery code works once.' : 'Open Google Authenticator and enter the current 6-digit code for your Flavrly account.'} />}
        <Field key={recovery ? 'recovery' : 'code'} label={recovery ? 'Recovery code' : 'Authenticator code'} value={code} onChangeText={setCode} keyboardType={recovery ? 'default' : 'number-pad'} autoCapitalize={recovery ? 'characters' : 'none'}
          autoCorrect={false} autoComplete="one-time-code" maxLength={recovery ? 11 : 6} autoFocus={!enroll} onSubmitEditing={() => void run(sendCode)} error={error} style={{ fontSize: 22, lineHeight: 30, letterSpacing: 4, fontVariant: ['tabular-nums'] }} />
        <Button title={enroll ? 'Verify & enable' : 'Verify & sign in'} icon="shield-checkmark" onPress={() => void run(sendCode)} busy={busy} disabled={!code.trim()} />
        {!enroll && (
          <>
            <Button title={recovery ? 'Use my authenticator code instead' : 'Lost your authenticator? Use a recovery code'} kind="plain" onPress={() => { setRecovery(!recovery); setCode(''); setError(null); }} disabled={busy} />
            {recovery && <Txt v="small" color="muted">No recovery codes left? Ask your platform super admin to reset your authenticator. You set it up again at your next sign-in.</Txt>}
          </>
        )}
        <Button title="Back" kind="plain" onPress={() => { setEnroll(null); setCode(''); go('password'); }} disabled={busy} />
      </>
    );
  } else {
    body = (
      <>
        <Head title="Save your recovery codes" body="If you lose your phone, each code signs you in once instead of an authenticator code. They are shown only now. Keep them somewhere safe, not only on this tablet." />
        <Card>{codes.map((x) => <Txt key={x} v="heading" num translate="no" selectable style={{ textAlign: 'center', letterSpacing: 2 }}>{x}</Txt>)}</Card>
        <Button title="Copy codes" icon="copy-outline" kind="outline" onPress={() => copy(codes.join('\n'))} />
        <Button title="I have saved them" icon="checkmark" onPress={() => void run(finish)} busy={busy} />
      </>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl, paddingTop: inset.top + space.xl, paddingBottom: inset.bottom + space.xl }}>
        <View style={{ width: '100%', maxWidth: 440, gap: space.md }}>
          <Image source={require('@/assets/images/icon.png')} accessibilityLabel="Flavrly Kitchen" style={{ width: 64, height: 64, borderRadius: radius.md }} />
          {body}
          {step === 'password' && <View style={{ marginHorizontal: -space.lg, marginTop: space.md }}><Chips items={APP_LANGS.map((l) => ({ id: l.code, label: l.name, raw: true }))} value={lang} onChange={setLang} /></View>}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Head({ title, body }: { title: string; body: string }) {
  return (
    <View style={{ gap: space.xs, marginBottom: space.sm }}>
      <Txt v="display" accessibilityRole="header">{title}</Txt>
      <Txt color="muted">{body}</Txt>
    </View>
  );
}
