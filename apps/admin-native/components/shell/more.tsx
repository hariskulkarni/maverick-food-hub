import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Row, Screen, Sheet, Toggle, Txt, useFeedback } from '@/components/ui';
import { APP_VERSION } from '@/lib/api';
import { lockSupported, setLockWanted, useLockWanted } from '@/lib/app-lock';
import { APP_LANGS, setLang, useLang } from '@/lib/i18n';
import { useSession, type StaffRole } from '@/lib/session';
import { useQuickActions } from '@/lib/shell-state';
import { useTheme } from '@/lib/theme';
import { RestaurantSheet } from './restaurant-sheet';

const ROLE: Record<StaffRole, string> = {
  ADMIN: 'Restaurant admin', SUPER_ADMIN: 'Super admin', ADMIN_ASSIST: 'Admin assist', DEVELOPER: 'Developer', QA: 'QA', GUEST: 'Guest',
};

/** The account, and how the app behaves on this phone. Every area is in the side menu. */
export function More() {
  const { c } = useTheme();
  const { me, signOut } = useSession();
  const { toast, ask } = useFeedback();
  const router = useRouter();
  useQuickActions(null);
  const lang = useLang();
  const lock = useLockWanted();
  const [canLock, setCanLock] = useState(true);
  const [sheet, setSheet] = useState<'restaurant' | 'language' | null>(null);
  useEffect(() => { void lockSupported().then(setCanLock, () => setCanLock(false)); }, []);

  if (!me) return null;
  const active = me.restaurants.find((r) => r.id === me.activeRestaurantId);
  const mark = <Ionicons name="checkmark-circle" size={22} color={c.primary} accessibilityLabel="Selected" />;

  const leave = async () => {
    if ((await ask({ title: 'Sign out?', body: 'This phone gets no more order alerts until somebody signs in again.', yes: 'Sign out', danger: true })) !== null) await signOut();
  };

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
        <Toggle title="App lock" value={canLock && lock} disabled={!canLock}
          sub={canLock ? 'Asks for your fingerprint, face or phone PIN at the start and after 5 minutes away' : 'Set a screen lock in the settings of this phone first'}
          onChange={(v) => { void setLockWanted(v).then((ok) => { if (!ok) toast('The app lock was not changed.', 'danger'); }); }} />
        <Row icon="contrast" title="Appearance" sub="Light or dark, like your phone" />
        <Row icon="information-circle" title="App version" right={<Txt v="strong" num translate="no">{APP_VERSION}</Txt>} />
      </Card>

      <Button title="Sign out" icon="log-out-outline" kind="outline" onPress={() => void leave()} />

      <RestaurantSheet open={sheet === 'restaurant'} onClose={() => setSheet(null)} />
      <Sheet open={sheet === 'language'} onClose={() => setSheet(null)} title="Language">
        {APP_LANGS.map((l) => <Row key={l.code} raw title={l.name} right={l.code === lang ? mark : undefined} onPress={() => { setSheet(null); setLang(l.code); }} />)}
      </Sheet>
    </Screen>
  );
}
