/** What may stand in front of the screens: no connection at the start, the app lock, an update. */
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { AppState, Modal, ScrollView, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, IconButton, Txt, useFeedback, type IconName } from '@/components/ui';
import { guard } from '@/lib/app-guard';
import { lockOn, setUnlocked, useLock, useLockLost, useQuestion, useUnlocked } from '@/lib/app-lock';
import { openDownload, useAppUpdate } from '@/lib/app-update';
import { dayClock } from '@/lib/format';
import { openSavedLogin, touchSavedLogin, useSavedState, useSavedWho } from '@/lib/saved-login';
import { setSignInNotice, useSession } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';
import { LockSetup } from './lock-setup';
import { LockPage, Unlock } from './unlock';

/** One calm message in the middle of the screen. */
export function FullPage({ icon, title, body, children }: { icon: IconName; title: string; body?: string; children?: ReactNode }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl, paddingTop: inset.top + space.xl, paddingBottom: inset.bottom + space.xl }}>
      <View style={{ width: '100%', maxWidth: 420, gap: space.md, alignItems: 'center' }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={38} color={c.onPrimarySoft} /></View>
        <Txt v="title" accessibilityRole="header" style={{ textAlign: 'center' }}>{title}</Txt>
        {body ? <Txt color="muted" style={{ textAlign: 'center' }}>{body}</Txt> : null}
        <View style={{ alignSelf: 'stretch', gap: space.sm, marginTop: space.md }}>{children}</View>
      </View>
    </ScrollView>
  );
}

/** Instead of an empty screen when something in a screen breaks. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => { console.error(error.stack); }, [error]); // where it broke: React logs only the component
  useEffect(() => { void SplashScreen.hideAsync().catch(() => {}); }, []);
  return (
    <SafeAreaProvider>
      <FullPage icon="alert-circle-outline" title="Something went wrong" body="This screen stopped. Check whether your last change went through before you repeat it. If this comes back, tell the Flavrly team what you did.">
        <Button title="Try again" icon="refresh" onPress={() => void retry()} />
        <Button kind="outline" title="Go to the first screen" icon="home-outline" onPress={() => { router.replace('/'); void retry(); }} />
      </FullPage>
    </SafeAreaProvider>
  );
}

const GONE = 'Too many wrong tries. The saved login on this phone is gone. Sign in with your password.';

function LockScreen() {
  const { c } = useTheme();
  const { me, signOut, reload } = useSession();
  const saved = useSavedWho();
  const [passed, setPassed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Somebody else may hold the phone when it comes back.
  useEffect(() => { const sub = AppState.addEventListener('change', (s) => { if (s === 'background') setPassed(false); }); return () => sub.remove(); }, []);

  const open = async () => {
    if (me) return setUnlocked(true);
    setPassed(true);
    setBusy(true);
    setError(null);
    const r = await openSavedLogin().catch(() => 'offline' as const);
    if (r === 'ok') {
      await reload();
      setUnlocked(true);
    } else if (r === 'ended') setSignInNotice('Your saved login has ended. That happens after 30 days, after 7 days without use, after a new password, or when somebody ends it. Sign in with your password.');
    else setError(r === 'network' ? 'Your account may not sign in from this network.' : r === 'offline' ? 'No connection to Flavrly. Check the internet and try again.' : 'Flavrly could not do this. Try again.');
    setBusy(false);
  };

  const name = me?.name ?? saved?.name ?? me?.email ?? saved?.email;
  const restaurant = me ? me.restaurants.find((r) => r.id === me.activeRestaurantId)?.name : saved?.restaurant;
  const head = (
    <>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm }}><Ionicons name={passed ? 'lock-open' : 'lock-closed'} size={32} color={c.onPrimarySoft} /></View>
      {name ? <Txt v="title" accessibilityRole="header" translate="no" numberOfLines={2} style={{ textAlign: 'center' }}>{name}</Txt> : null}
      <Txt color="muted" translate={restaurant ? 'no' : undefined} numberOfLines={2} style={{ textAlign: 'center' }}>{restaurant ?? 'Flavrly Admin is locked'}</Txt>
    </>
  );
  const leave = <Button title={me ? 'Sign out' : 'Sign in with my password'} kind="plain" disabled={busy} onPress={() => void signOut()} />;
  if (passed && !me) {
    return (
      <LockPage head={head}>
        {error ? <Txt color="danger" accessibilityLiveRegion="assertive" style={{ textAlign: 'center' }}>{error}</Txt> : null}
        <Button title={busy ? 'Opening' : 'Try again'} icon="refresh" busy={busy} onPress={() => void open()} style={{ alignSelf: 'stretch' }} />
        {leave}
      </LockPage>
    );
  }
  return <Unlock head={head} onDone={() => void open()} onGone={() => void signOut(GONE)}>{leave}</Unlock>;
}

/** A fresh unlock that a screen asks for (confirmOwner). */
function Question() {
  const { signOut } = useSession();
  const q = useQuestion();
  return (
    <Modal visible={!!q} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => q?.answer(false)}>
      {q && (
        <Unlock head={<><Txt v="title" accessibilityRole="header" style={{ textAlign: 'center' }}>{q.title}</Txt><Txt color="muted" style={{ textAlign: 'center' }}>Unlock again to go on.</Txt></>}
          onDone={() => q.answer(true)} onGone={() => { q.answer(false); void signOut(GONE); }}>
          <Button title="Cancel" kind="plain" onPress={() => q.answer(false)} />
        </Unlock>
      )}
    </Modal>
  );
}

/** Says a day before that the sign-in on this phone ends. */
function EndNotice() {
  const { signOut } = useSession();
  const { ask } = useFeedback();
  const ends = useSavedState()?.endsAt;
  const told = useRef(false);
  const tell = useEffectEvent(async (at: string) => {
    const now = await ask({ title: 'Sign in again soon', body: `Your sign-in on this phone ends on ${dayClock(at)}. Then it asks for your password and code, and new orders do not ring here until you sign in.`, yes: 'Sign in now', no: 'Later' });
    if (now !== null) await signOut();
  });
  useEffect(() => {
    if (!ends || told.current || Date.parse(ends) - Date.now() > 86_400_000) return;
    told.current = true;
    void tell(ends);
  }, [ends]);
  return null;
}

/** Without the lock nobody knows who holds the phone: only a full sign-in may choose a new one. */
function LockLost() {
  const { signOut } = useSession();
  useEffect(() => { void signOut('This phone could not read your app lock, so you are signed out. Sign in with your password and choose a lock again.'); }, [signOut]);
  return <FullPage icon="lock-closed-outline" title="Signing out" />;
}

export function LockGate({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const { me } = useSession();
  const lock = useLock();
  const lost = useLockLost();
  const unlocked = useUnlocked();
  const saved = useSavedWho();
  const mine = !!me && lock?.user === me.id;
  // Nobody is signed in, but this phone has a saved login: an unlock signs in.
  const locked = me ? mine && lockOn(lock) && !unlocked : !!saved;

  useEffect(() => { guard?.setCover(locked || (mine && lockOn(lock)) ? c.bg : null); }, [locked, mine, lock, c.bg]);
  useEffect(() => {
    if (!me || !mine) return;
    if (!lockOn(lock)) setUnlocked(true); // nothing to ask for
    if (unlocked) void touchSavedLogin(me);
  }, [me, mine, lock, unlocked]);

  // Before the first unlock no screen is drawn at all. Later they keep their place, under a window of its own: a sheet
  // that is open is a window too, and an ordinary view would lie below it.
  const [opened, setOpened] = useState(false);
  if (opened !== mine && !(mine && locked)) setOpened(mine);
  if (me && lost) return <LockLost />;
  if (me && !mine) return <LockSetup user={me.id} onDone={() => setUnlocked(true)} />;
  if (locked && (!opened || !me)) return <LockScreen />;
  return (
    <>
      {children}
      <EndNotice />
      <Question />
      <Modal visible={locked} animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}><LockScreen /></Modal>
    </>
  );
}

const size = (n: number | null) => (n ? ` (${(n / 1048576).toFixed(0)} MB)` : '');

export function UpdateGate({ children }: { children: ReactNode }) {
  const { latest, required, offer, dismiss } = useAppUpdate();
  const { toast } = useFeedback();
  const inset = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try { if (!(await openDownload())) toast('The download address is not from Flavrly, so it was not opened. Tell the Flavrly team.', 'danger'); } catch { toast('The download did not open. Check the internet and try again.', 'danger'); } finally { setBusy(false); }
  };
  if (required && latest) {
    return (
      <FullPage icon="cloud-download-outline" title="Update required" body="This version no longer works with Flavrly. Download the new one, then tap the file and choose Install. You stay signed in.">
        {latest.releaseNotes ? <Txt v="small" color="muted" translate="no" style={{ textAlign: 'center' }}>{latest.releaseNotes}</Txt> : null}
        <Button title={`Download version ${latest.versionName}${size(latest.fileSize)}`} icon="download" onPress={() => void download()} busy={busy} />
      </FullPage>
    );
  }
  return (
    <>
      {children}
      {offer && latest ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: space.md, right: space.md, top: inset.top + space.sm, alignItems: 'center' }}>
          <Card style={{ width: '100%', maxWidth: 560, elevation: 6, paddingVertical: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <Txt v="strong">{`New version ${latest.versionName}`}</Txt>
                {latest.releaseNotes ? <Txt v="small" color="muted" translate="no" numberOfLines={2}>{latest.releaseNotes}</Txt> : null}
              </View>
              <Button title="Download" kind="soft" onPress={() => void download()} busy={busy} style={{ minHeight: 48 }} />
              <IconButton icon="close" label="Not now" onPress={dismiss} />
            </View>
          </Card>
        </View>
      ) : null}
    </>
  );
}
