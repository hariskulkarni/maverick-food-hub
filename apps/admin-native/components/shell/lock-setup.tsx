/** Choosing how this phone unlocks the app: after the first sign-in, and later from Account. */
import { useEffect, useState } from 'react';
import { BackHandler } from 'react-native';
import * as Device from 'expo-device';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Row, Toggle, Txt, useFeedback } from '@/components/ui';
import { guard } from '@/lib/app-guard';
import { askPhone, getLock, lockOn, saveLock, useSecret, type Method } from '@/lib/app-lock';
import { haptic } from '@/lib/haptics';
import { easyPin, MIN_DOTS } from '@/lib/lock-rules';
import { endSavedLogin, wantSavedLogin } from '@/lib/saved-login';
import { useTheme } from '@/lib/theme';
import { bioIcon, bioName, LockPage, PatternPad, PinPad, usePhoneCan } from './unlock';

export function useRooted() {
  const [rooted, setRooted] = useState(false);
  useEffect(() => { void Device.isRootedExperimentalAsync().then(setRooted, () => {}); }, []);
  return rooted;
}
export function RootedCard() {
  return (
    <Card tone="warning">
      <Txt v="strong" color="warning">This phone looks rooted</Txt>
      <Txt v="small" color="warning">Other apps can then read what is stored on it, also your saved login. Better use a phone that is not rooted.</Txt>
    </Card>
  );
}

function Head({ title, body }: { title: string; body: string }) {
  const { c } = useTheme();
  return (
    <>
      <Ionicons name="shield-checkmark" size={44} color={c.primary} />
      <Txt v="title" accessibilityRole="header" style={{ textAlign: 'center' }}>{title}</Txt>
      <Txt color="muted" style={{ textAlign: 'center' }}>{body}</Txt>
    </>
  );
}

/** `onCancel` is missing after the first sign-in: there something must be chosen. */
export function LockSetup({ user, onDone, onCancel }: { user: string; onDone: () => void; onCancel?: () => void }) {
  const { toast } = useFeedback();
  const can = usePhoneCan();
  const rooted = useRooted();
  useSecret('lock-setup');
  const [method, setMethod] = useState<'pin' | 'pattern' | null>(null);
  const [first, setFirst] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [hideLine, setHideLine] = useState(false);
  const [busy, setBusy] = useState(false);
  // On the page itself: a message of the app would lie behind this window.
  const [problem, setProblem] = useState<string | null>(null);
  const bio = !!can && (can.face || can.finger);

  const start = (m: typeof method) => { setMethod(m); setFirst(null); setCode(null); setProblem(null); };
  useEffect(() => {
    if (!method) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setMethod(null); setFirst(null); setCode(null); setProblem(null); return true; });
    return () => sub.remove();
  }, [method]);

  const save = async (m: Method, withBio: boolean, secret?: string) => {
    setBusy(true);
    try {
      const before = getLock();
      if (m === 'off') await endSavedLogin(true).catch(() => endSavedLogin(false));
      else if (before?.user !== user || !lockOn(before)) wantSavedLogin();
      await saveLock({ user, method: m, bio: withBio, hideLine }, secret);
      onDone();
      toast(m === 'off' ? 'The app lock is off.' : 'The app lock is set.');
    } catch {
      haptic.refused();
      setProblem('This phone could not save it. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const refuse = (text: string) => { haptic.refused(); setProblem(text); setRound((n) => n + 1); };
  const typed = (next: string) => {
    setProblem(null);
    if (first === null) {
      if (method === 'pin' && easyPin(next)) return refuse('That PIN is easy to guess. Choose another one.');
      if (method === 'pattern' && next.length < MIN_DOTS) return refuse(`Join at least ${MIN_DOTS} dots.`);
      setFirst(next);
    } else if (next !== first) {
      setFirst(null);
      refuse('That was not the same. Start again.');
    } else if (bio) setCode(next);
    else void save(method!, false, next);
  };
  const said = problem ? <Txt v="small" color="danger" accessibilityLiveRegion="assertive" style={{ textAlign: 'center' }}>{problem}</Txt> : null;

  if (method && code !== null && can) {
    return (
      <LockPage head={<Head title="Open faster?" body={method === 'pin' ? 'Use your face or fingerprint first. Your PIN always works too.' : 'Use your face or fingerprint first. Your pattern always works too.'} />}>
        {said}
        <Button title={bioName(can)} icon={bioIcon(can)} busy={busy} style={{ alignSelf: 'stretch' }} onPress={() => void askPhone('Use it to open Flavrly Admin', true).then((ok) => { if (ok) void save(method, true, code); })} />
        <Button title="Not now" kind="plain" disabled={busy} onPress={() => void save(method, false, code)} />
      </LockPage>
    );
  }
  if (method) {
    const pad = { onDone: typed, round: first === null ? round : -1 - round, disabled: busy };
    return (
      <LockPage head={<Head title={method === 'pin' ? (first === null ? 'Choose a PIN' : 'Enter the PIN again') : first === null ? 'Draw a pattern' : 'Draw it again'}
        body={method === 'pin' ? 'Six digits, only for this app. No rows like 123456.' : `Join at least ${MIN_DOTS} dots.`} />}>
        {said}
        {method === 'pin' ? <PinPad {...pad} /> : <PatternPad {...pad} hideLine={hideLine} />}
        {method === 'pattern' && first === null && <Toggle title="Hide the line" sub="Nobody beside you sees what you draw" value={hideLine} onChange={setHideLine} />}
        <Button title="Back" kind="plain" disabled={busy} onPress={() => start(null)} />
      </LockPage>
    );
  }
  return (
    <LockPage head={<Head title="How do you want to unlock?" body="Next time you open the app with this, without your password and code. It works for 30 days, or until you do not open the app for 7 days." />}>
      {said}
      {rooted && <RootedCard />}
      <Card style={{ alignSelf: 'stretch' }}>
        {guard && <Row icon="keypad" tone="primary" title="PIN" sub={bio ? 'Six digits, with your face or fingerprint if you like' : 'Six digits, only for this app'} onPress={() => start('pin')} />}
        {guard && <Row icon="apps" tone="primary" title="Pattern" sub={bio ? 'Join the dots, with your face or fingerprint if you like' : 'Join the dots, only for this app'} onPress={() => start('pattern')} />}
        {can?.screenLock && <Row icon={bioIcon(can)} tone="primary" title="Screen lock of this phone" sub="What you use to open the phone itself" onPress={() => void askPhone('Open Flavrly Admin').then((ok) => { if (ok) void save('phone', false); })} />}
      </Card>
      <Txt v="small" color="muted" style={{ textAlign: 'center' }}>Without a lock, anybody who holds this phone can open the app, until you sign out or do not use it for 8 hours.</Txt>
      <Button title="Go on without a lock" kind="plain" disabled={busy} onPress={() => void save('off', false)} />
      {onCancel && <Button title="Cancel" kind="outline" disabled={busy} onPress={onCancel} style={{ alignSelf: 'stretch' }} />}
    </LockPage>
  );
}
