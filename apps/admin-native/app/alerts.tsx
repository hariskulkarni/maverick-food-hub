import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Badge, Button, Card, Chips, Empty, Row, Screen, Toggle, Txt, useFeedback, type IconName } from '@/components/ui';
import { kindsFor, orderWatch, registerPhone, setAlertChoices, startAlerts, stopAlerts, useAlertChoices, usePushReady, type AlertKind, type AlertStatus, type OrderSound, type PhoneSetting } from '@/lib/alerts';
import { clock } from '@/lib/format';
import { isPlatform, useSession } from '@/lib/session';
import { space } from '@/lib/theme';

const KINDS: Record<AlertKind, { title: string; sub: string }> = {
  order: { title: 'New orders', sub: 'Rings until somebody opens, accepts or silences it' },
  late: { title: 'Orders waiting too long', sub: 'Nobody has accepted the order yet' },
  sos: { title: 'Rider SOS', sub: 'A rider asks for help. Rings until you react' },
  booking: { title: 'Table bookings', sub: 'A new booking is confirmed' },
  approval: { title: 'Approvals', sub: 'A request waits for your decision' },
  other: { title: 'Other messages', sub: 'Support, payments and sign-ins. They need push messages' },
};
const SOUNDS: { id: OrderSound; label: string }[] = [{ id: 'alarm', label: 'Alarm' }, { id: 'bell', label: 'Bell' }, { id: 'siren', label: 'Siren' }];

/** What the phone's settings say. They change outside the app, so it looks again while the screen is open. */
function useAlertStatus() {
  const [status, setStatus] = useState<AlertStatus | undefined>(() => orderWatch?.status());
  const look = () => setStatus(orderWatch?.status());
  useEffect(() => {
    const timer = setInterval(() => { if (AppState.currentState === 'active') setStatus(orderWatch?.status()); }, 2000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setStatus(orderWatch?.status()); });
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
  return { status, look };
}

function Check({ ok, title, good, bad, icon, fix, action, optional }: { ok: boolean; title: string; good: string; bad: string; icon: IconName; fix: () => void; action: string; optional?: boolean }) {
  return (
    <View style={{ gap: space.xs }}>
      <Row title={title} sub={ok ? good : bad} icon={icon} tone={ok ? 'success' : optional ? 'warning' : 'danger'} right={ok ? <Badge text="OK" tone="success" icon="checkmark" /> : undefined} />
      {!ok && <Button title={action} kind="soft" onPress={fix} style={{ alignSelf: 'stretch', minHeight: 48 }} />}
    </View>
  );
}

export default function AlertsScreen() {
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const { sound, off } = useAlertChoices();
  const push = usePushReady();
  const { status: s, look } = useAlertStatus();
  if (!me) return null;
  if (!orderWatch || !s) {
    return <Screen title="Order alerts" back><Empty icon="notifications-off-outline" title="No alerts in this version" body="This build of the app has no alert service. Install the app from the Flavrly download page." /></Screen>;
  }

  const kinds = kindsFor(me);
  const watches = kinds.length > 1;
  const on = s.wanted && !s.problem;
  const settings = (name: PhoneSetting) => {
    try { orderWatch?.openSetting(name); } catch { toast('The settings of the phone did not open.', 'danger'); }
  };

  /** True when alerts may be shown. Explains first, then asks Android. */
  async function allowNotifications() {
    const now = await Notifications.getPermissionsAsync();
    if (now.granted) return true;
    if (await ask({ title: 'Allow notifications', body: 'The app rings and shows a new order with a notification. Without it, this phone stays silent.', yes: 'Continue', no: 'Not now' }) === null) return false;
    if (!now.canAskAgain) { settings('notifications'); return false; }
    const granted = (await Notifications.requestPermissionsAsync()).granted;
    if (granted) void registerPhone();
    return granted;
  }

  async function change(next: boolean) {
    if (!me) return;
    if (!next) {
      if (await ask({ title: 'Switch order alerts off?', body: 'This phone does not ring for new orders any more.', yes: 'Switch off', danger: true }) !== null) stopAlerts();
    } else if (!(await allowNotifications())) toast('Order alerts need notifications.', 'danger');
    else if (!startAlerts(me)) toast('Android did not start the order alerts. Try again.', 'danger');
    look();
  }

  async function ring() {
    if (await allowNotifications()) orderWatch?.test();
    else toast('Order alerts need notifications.', 'danger');
    look();
  }

  const state = s.problem === 'signin' ? 'Stopped. Sign in again and switch it on.'
    : s.problem === 'refused' ? 'Stopped. This account gets no order alerts.'
    : !on ? 'This phone does not ring for orders'
    : !s.running ? 'Android has stopped it. Switch it off and on again.'
    : s.lastOk ? `Last check ${clock(new Date(s.lastOk))}` : 'Checking now';

  return (
    <Screen title="Order alerts" back>
      {watches ? (
        <Card tone={on && s.running ? 'success' : undefined}>
          <Toggle title="Order alerts on" sub={state} value={on} onChange={(v) => void change(v)} />
          <Txt v="small" color="muted">{isPlatform(me)
            ? 'The phone asks Flavrly every few seconds, also when the app is closed and after a restart.'
            : 'The phone asks Flavrly every few seconds for new orders, also when the app is closed and after a restart.'}</Txt>
        </Card>
      ) : null}

      <Card>
        <Txt v="heading" accessibilityRole="header">Alert me about</Txt>
        {kinds.map((k) => (
          <Toggle key={k} title={KINDS[k].title} sub={KINDS[k].sub} value={!off.includes(k)} onChange={(v) => setAlertChoices({ off: v ? off.filter((x) => x !== k) : [...off, k] })} />
        ))}
      </Card>

      {watches ? (
        <Card>
          <Txt v="heading" accessibilityRole="header">{isPlatform(me) ? 'Test sound' : 'Sound of a new order'}</Txt>
          <View style={{ marginHorizontal: -space.lg }}><Chips items={SOUNDS} value={sound} onChange={(v) => setAlertChoices({ sound: v })} /></View>
          <Button title="Ring now" icon="volume-high" kind="outline" onPress={() => void ring()} />
          <Txt v="small" color="muted">It rings like a new order, for 15 seconds.</Txt>
        </Card>
      ) : null}

      <Card>
        <Txt v="heading" accessibilityRole="header">Is this phone ready?</Txt>
        <Check ok={s.notifications} title="Notifications" icon="notifications-outline" good="Allowed" bad="Not allowed. The phone stays silent." action="Allow notifications" fix={() => void allowNotifications().then(look)} />
        {watches ? (
          <>
            {s.notifications ? <Check ok={s.channel} title="New orders are loud" icon="megaphone-outline" good="The phone rings for them" bad="Made silent in the settings of the phone." action="Open the setting" fix={() => settings('channel')} /> : null}
            <Check ok={s.volume > 0.3} title="Alarm volume" icon="volume-high-outline" good="Loud enough" bad="Alerts use the alarm volume, and it is low." action="Open sound settings" fix={() => settings('volume')} />
            <Check ok={s.fullScreen} title="Show over the lock screen" icon="phone-portrait-outline" good="A new order lights up the screen" bad="A new order rings, but the screen shows only a small message." action="Allow full screen" fix={() => settings('fullScreen')} />
            <Check ok={s.battery} title="Battery saving" icon="battery-charging-outline" good="Does not stop the alerts" bad="Android may pause the alerts when the phone lies still. Let the app run without limits." action="Let it run" fix={() => settings('battery')} />
            <Check ok={!s.disturb} optional={!s.silentMode} title="Do Not Disturb" icon="moon-outline" good="Off" bad={s.silentMode ? 'Total silence is on. Nothing rings.' : 'It is on. Alerts ring only when it lets alarms through.'} action="Open the setting" fix={() => settings('disturb')} />
            <Row title="Last answer from Flavrly" sub={s.lastOk ? clock(new Date(s.lastOk)) : 'None yet'} icon="cloud-done-outline" tone={on && s.lastOk ? 'success' : 'neutral'} />
          </>
        ) : null}
        <Row title="Push messages" sub={push ? 'This phone is registered' : push === false ? 'Not available. Order alerts work without them.' : 'Not registered yet'} icon="paper-plane-outline" tone={push ? 'success' : 'neutral'} />
        <Txt v="small" color="muted">Some phones have one more battery list of their own, often named Auto start. Allow Flavrly Admin there too.</Txt>
      </Card>

      {watches ? (
        <Card>
          <Txt v="heading" accessibilityRole="header">Switch in quick settings</Txt>
          <Txt color="muted">{s.canOfferTile ? 'Switch the alerts on and off from the top of the screen, without opening the app.' : 'Open quick settings at the top of the screen, press the pencil and drag Order alerts in.'}</Txt>
          {s.canOfferTile ? <Button title="Add the switch" icon="add" kind="outline" onPress={() => orderWatch?.offerTile()} /> : null}
        </Card>
      ) : null}
    </Screen>
  );
}
