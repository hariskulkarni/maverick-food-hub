import { useState } from 'react';
import { Modal } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Row, Screen, Sheet, Toggle, Txt, useFeedback } from '@/components/ui';
import { APP_VERSION } from '@/lib/api';
import { askPhone, changeLock, confirmOwner, lockOn, useLock, type Method } from '@/lib/app-lock';
import { ago, dayClock } from '@/lib/format';
import { APP_LANGS, setLang, useLang } from '@/lib/i18n';
import type { Delay } from '@/lib/lock-rules';
import { endSavedLogin, useSavedState } from '@/lib/saved-login';
import { useSession, type StaffRole } from '@/lib/session';
import { useQuickActions } from '@/lib/shell-state';
import { useTheme } from '@/lib/theme';
import { LockSetup, RootedCard, useRooted } from './lock-setup';
import { RestaurantSheet } from './restaurant-sheet';
import { bioName, usePhoneCan } from './unlock';

const ROLE: Record<StaffRole, string> = {
  ADMIN: 'Restaurant admin', SUPER_ADMIN: 'Super admin', ADMIN_ASSIST: 'Admin assist', DEVELOPER: 'Developer', QA: 'QA', GUEST: 'Guest',
};

const METHOD: Record<Method, string> = { pin: 'PIN', pattern: 'Pattern', phone: 'Screen lock of this phone', off: 'Off' };
const DELAY: Record<Delay, string> = { 0: 'At once', 1: 'After 1 minute', 5: 'After 5 minutes', 15: 'After 15 minutes' };

/** The account, and how the app behaves on this phone. Every area is in the side menu. */
export function More() {
  const { c } = useTheme();
  const { me, signOut } = useSession();
  const { toast, ask } = useFeedback();
  const router = useRouter();
  useQuickActions(null);
  const lang = useLang();
  const lock = useLock();
  const can = usePhoneCan();
  const rooted = useRooted();
  const saved = useSavedState();
  const [setup, setSetup] = useState(false);
  const [sheet, setSheet] = useState<'restaurant' | 'language' | 'delay' | null>(null);

  if (!me) return null;
  const active = me.restaurants.find((r) => r.id === me.activeRestaurantId);
  const mark = <Ionicons name="checkmark-circle" size={22} color={c.primary} accessibilityLabel="Selected" />;

  const leave = async () => {
    if ((await ask({ title: 'Sign out?', body: 'This phone gets no more order alerts until somebody signs in again.', yes: 'Sign out', danger: true })) !== null) await signOut();
  };

  /** Every change needs the present way in. */
  const change = async (title: string, f: () => void | Promise<unknown>) => {
    const no = lockOn(lock) ? await confirmOwner(title) : null;
    if (no) toast(no, 'danger');
    if (no !== null) return;
    try { await f(); } catch { toast('This was not changed. Try again.', 'danger'); }
  };
  const setBio = async (on: boolean) => { if (!on || (await askPhone('Use it to open Flavrly Admin', true))) await changeLock({ bio: on }); };
  const endSaved = async () => {
    if ((await ask({ title: 'End the saved login?', body: 'You stay signed in now. After that this phone asks for your password and code.', yes: 'End it', danger: true })) === null) return;
    await change('End the saved login', async () => { await endSavedLogin(true); toast('The saved login has ended.'); });
  };
  const own = lock?.method === 'pin' || lock?.method === 'pattern';

  return (
    <Screen title="Account">
      <Card>
        <Row icon="person" tone="primary" title={me.name ?? me.email ?? ''} sub={me.name ? me.email ?? undefined : undefined} raw />
        <Txt v="small" color="muted">{ROLE[me.role]}</Txt>
        {active && (me.restaurants.length > 1
          ? <Row icon="storefront" title="Restaurant" sub="Tap to change" right={<Txt v="strong" translate="no" style={{ flexShrink: 1 }}>{active.name}</Txt>} onPress={() => setSheet('restaurant')} />
          : <Row icon="storefront" title={active.name} raw />)}
      </Card>

      <Card>
        <Txt v="heading" accessibilityRole="header">This phone</Txt>
        <Row icon="notifications" title="Alerts" sub="Sound, vibration and notifications" onPress={() => router.push('/alerts')} />
        <Row icon="language" title="Language" right={<Txt v="strong" translate="no">{APP_LANGS.find((l) => l.code === lang)?.name}</Txt>} onPress={() => setSheet('language')} />
        <Row icon="contrast" title="Appearance" sub="Light or dark, like your phone" />
        <Row icon="information-circle" title="App version" right={<Txt v="strong" num translate="no">{APP_VERSION}</Txt>} />
      </Card>

      <Card>
        <Txt v="heading" accessibilityRole="header">Security</Txt>
        <Row icon="lock-closed" title="App lock" sub="Tap to change" right={<Txt v="strong" style={{ flexShrink: 1 }}>{METHOD[lock?.method ?? 'off']}</Txt>} onPress={() => void change('Change the app lock', () => setSetup(true))} />
        {own && can && (can.face || can.finger) && <Toggle title={bioName(can)} sub="Asked first" value={lock.bio} onChange={(v) => void change('Change the app lock', () => setBio(v))} />}
        {lock?.method === 'pattern' && <Toggle title="Hide the line" sub="Nobody beside you sees what you draw" value={lock.hideLine} onChange={(v) => void change('Change the app lock', () => changeLock({ hideLine: v }))} />}
        {lockOn(lock) && <Row icon="timer" title="Lock when I leave the app" sub={DELAY[lock?.delay ?? 1]} onPress={() => setSheet('delay')} />}
        {saved?.saved && (
          <>
            <Row icon="key" title="Saved login" sub={`Last used ${ago(saved.usedAt)}. Ends on ${dayClock(saved.endsAt)}.`} />
            <Button title="End it" kind="outline" onPress={() => void endSaved()} style={{ alignSelf: 'flex-start' }} />
          </>
        )}
      </Card>
      {rooted && <RootedCard />}

      <Button title="Sign out" icon="log-out-outline" kind="outline" onPress={() => void leave()} />

      <Modal visible={setup} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setSetup(false)}>
        <LockSetup user={me.id} onDone={() => setSetup(false)} onCancel={() => setSetup(false)} />
      </Modal>
      <Sheet open={sheet === 'delay'} onClose={() => setSheet(null)} title="Lock when I leave the app">
        {([0, 1, 5, 15] as const).map((d) => <Row key={d} title={DELAY[d]} right={d === lock?.delay ? mark : undefined} onPress={() => { setSheet(null); void change('Change the app lock', () => changeLock({ delay: d })); }} />)}
      </Sheet>
      <RestaurantSheet open={sheet === 'restaurant'} onClose={() => setSheet(null)} />
      <Sheet open={sheet === 'language'} onClose={() => setSheet(null)} title="Language">
        {APP_LANGS.map((l) => <Row key={l.code} raw title={l.name} right={l.code === lang ? mark : undefined} onPress={() => { setSheet(null); setLang(l.code); }} />)}
      </Sheet>
    </Screen>
  );
}
