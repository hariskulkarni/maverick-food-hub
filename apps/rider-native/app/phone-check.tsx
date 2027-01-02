/**
 * Phone check: everything on the phone that can stop tracking, each with one button to the right
 * setting, the battery steps of the phone maker, a test message, and the alarm for new orders. Opens by itself once when a
 * rider goes online with a new problem; it can always be skipped.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import NetInfo from '@react-native-community/netinfo';
import { ScreenHeader } from '../components/screen-header';
import { api, lastScreenSentAt } from '../lib/api';
import { sendingStatus, sendWaiting } from '../lib/background-location';
import { readDeviceContext, readPhoneState } from '../lib/device-context';
import { alarm } from '../lib/order-watch';
import { ALARM_CHECKS, alarmProblems, type AlarmCheck, type AlarmStatus } from '../lib/order-watch-core';
import { CHECKS, makerSteps, phoneProblems, type CheckId } from '../lib/tracking-core';
import { savedAgo } from '../lib/training-cache';
import { colors, font, radius, shadow, spacing, TOUCH } from '../lib/theme';

const TEXT: Record<CheckId, { title: string; good: string; bad: string; fix: string }> = {
  gps: {
    title: 'Location switch',
    good: 'On',
    bad: 'Location is off on this phone. Nobody can see where you are.',
    fix: 'Turn on location',
  },
  permission: {
    title: 'Location permission',
    good: 'Allowed all the time',
    bad: 'Flavrly may not use your location all the time. Tracking stops when the phone is locked or you open another app.',
    fix: 'Change permission',
  },
  precise: {
    title: 'Precise location',
    good: 'On',
    bad: 'Flavrly gets only an approximate place. Turn on "Use precise location".',
    fix: 'Open app settings',
  },
  battery: {
    title: 'Battery limits for Flavrly',
    good: 'None',
    bad: alarm
      ? 'The phone may stop Flavrly in the background. Press the button and choose "Allow".'
      : 'The phone may stop Flavrly in the background. Find Flavrly in the list and choose "Don\'t optimise" or "Unrestricted".',
    fix: alarm ? 'Remove battery limits' : 'Open battery settings',
  },
  'power-saver': {
    title: 'Power saver',
    good: 'Off',
    bad: 'Power saver is on. It can stop your location while the screen is off.',
    fix: 'Open power saver',
  },
  internet: {
    title: 'Internet',
    good: 'Connected',
    bad: 'No internet. Your positions wait on the phone and are sent later.',
    fix: 'Open network settings',
  },
  notifications: {
    title: 'Notifications',
    good: 'Allowed',
    bad: 'Notifications are off. You will not hear about new orders.',
    fix: 'Allow notifications',
  },
};

const ALARM_TEXT: Record<AlarmCheck, { title: string; good: string; bad: string; fix: string }> = {
  channel: {
    title: 'New order alarm',
    good: 'On',
    bad: 'The alarm is switched off or silent in the phone settings. Choose sound and pop on screen.',
    fix: 'Open alarm settings',
  },
  volume: {
    title: 'Alarm volume',
    good: 'Loud enough',
    bad: 'The alarm volume is low. Turn it up, or you may not hear a new order.',
    fix: 'Open sound settings',
  },
  fullScreen: {
    title: 'Order on the locked screen',
    good: 'Allowed',
    bad: 'The phone may not show a new order over the locked screen.',
    fix: 'Allow full screen',
  },
  disturb: {
    title: 'Do not disturb',
    good: 'Off',
    bad: 'Do not disturb is on. Allow alarms there, or turn it off while you ride.',
    fix: 'Open do not disturb',
  },
};
const SOUNDS: { id: AlarmStatus['sound']; name: string }[] = [
  { id: 'alarm', name: 'Alarm' },
  { id: 'bell', name: 'Bell' },
  { id: 'siren', name: 'Siren' },
];

/** Opens one page of the Android settings. iPhone, and a phone without that page, gets the page of the app. */
function openSetting(action: string, extras?: { key: string; value: string }[]) {
  const page = Platform.OS === 'android' ? Linking.sendIntent(`android.settings.${action}`, extras) : Promise.reject();
  page.catch(() => Linking.openSettings()).catch(() => {});
}

const TEST_WAIT_MS = 15_000;

/** Sends the position of now. Only while online: nothing leaves the phone off duty. */
async function sendTest(): Promise<string> {
  const me = await api.me().catch(() => null);
  if (!me) return 'No answer from Flavrly. Check your internet and try again.';
  if (!me.online) return 'You are offline, so nothing was sent. Go online on Home first, then test.';
  const at = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false }).catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), TEST_WAIT_MS)),
  ]);
  if (!at) return 'The phone does not know where it is. Go outside or near a window and try again.';
  try {
    const { queued } = await sendingStatus();
    await api.heartbeat(true, await readDeviceContext(queued).catch(() => undefined));
    await api.sendLocation(
      at.coords.latitude,
      at.coords.longitude,
      undefined,
      undefined,
      at.timestamp,
      at.coords.accuracy ?? undefined,
      (at as { mocked?: boolean }).mocked
    );
    await sendWaiting();
    return 'It works. Flavrly received your location.';
  } catch {
    return 'No answer from Flavrly. Check your internet and try again.';
  }
}

interface Shown {
  /** Null: this app has no alarm part. */
  alarm: AlarmStatus | null;
  problems: CheckId[];
  queued: number;
  lastSentAt: number | null;
}

async function look(): Promise<Shown> {
  const [phone, net, sending] = await Promise.all([readPhoneState(), NetInfo.fetch(), sendingStatus()]);
  return {
    alarm: alarm?.status() ?? null,
    problems: phoneProblems({ ...phone, internet: net.isConnected ?? undefined }),
    queued: sending.queued,
    lastSentAt: Math.max(sending.lastSentAt ?? 0, lastScreenSentAt()) || null,
  };
}

export default function PhoneCheckScreen() {
  const router = useRouter();
  const [shown, setShown] = useState<Shown | null>(null);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const maker = `${Device.manufacturer ?? ''} ${Device.modelName ?? ''}`.trim();
  const steps = Platform.OS === 'android' ? makerSteps(maker) : null;

  const refresh = useCallback(() => {
    look().then(setShown).catch(() => {});
  }, []);
  useFocusEffect(refresh);
  // Back from the settings of the phone.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  async function fix(id: CheckId) {
    if (id === 'gps') openSetting('LOCATION_SOURCE_SETTINGS');
    else if (id === 'permission') router.push('/location-disclosure');
    else if (id === 'battery' && alarm) alarm.openSetting('battery');
    else if (id === 'battery') openSetting('IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
    else if (id === 'power-saver') openSetting('BATTERY_SAVER_SETTINGS');
    else if (id === 'internet') openSetting('WIRELESS_SETTINGS');
    else if (id === 'notifications') {
      const asked = await Notifications.requestPermissionsAsync().catch(() => null);
      if (asked?.granted) refresh();
      else openSetting('APP_NOTIFICATION_SETTINGS', [{ key: 'android.provider.extra.APP_PACKAGE', value: Application.applicationId ?? '' }]);
    } else Linking.openSettings().catch(() => {});
  }

  async function test() {
    if (testing) return;
    setTesting(true);
    setResult(null);
    setResult(await sendTest());
    setTesting(false);
    refresh();
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScreenHeader title="Phone check" />
      {shown ? (
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.lead}>
            {shown.problems.length === 0
              ? 'Your phone is ready. Tracking keeps working while the phone is locked.'
              : 'Fix the red items so that you stay online and keep getting orders.'}
          </Text>
          <View style={styles.card}>
            {CHECKS.map((id) => {
              const bad = shown.problems.includes(id);
              const text = TEXT[id];
              return (
                <View key={id} style={styles.item}>
                  <Ionicons
                    name={bad ? 'close-circle' : 'checkmark-circle'}
                    size={26}
                    color={bad ? colors.dangerText : colors.successText}
                  />
                  <View style={styles.flex}>
                    <Text style={styles.title}>{text.title}</Text>
                    <Text style={styles.body}>{bad ? text.bad : text.good}</Text>
                    {bad ? (
                      <Pressable style={styles.fix} onPress={() => void fix(id)} accessibilityRole="button">
                        <Text style={styles.fixText}>{text.fix}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>

          {shown.alarm ? <AlarmCard status={shown.alarm} onChange={refresh} /> : null}

          {steps ? (
            <View style={styles.card}>
              <Text style={styles.title}>Battery settings of your phone</Text>
              <Text translate="no" style={styles.body}>{maker}</Text>
              {steps.map((s) => (
                <Text key={s} style={styles.body}>{s}</Text>
              ))}
              <Text style={styles.body}>The names can be a little different on your phone.</Text>
              <Pressable style={styles.fix} onPress={() => void Linking.openSettings().catch(() => {})} accessibilityRole="button">
                <Text style={styles.fixText}>Open app settings</Text>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.title}>Location last sent</Text>
              <Text style={styles.body}>{shown.lastSentAt ? savedAgo(shown.lastSentAt) : 'Not yet'}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.title}>Waiting on the phone</Text>
              <Text style={styles.body}>{shown.queued}</Text>
            </View>
            <Pressable style={styles.test} onPress={() => void test()} disabled={testing} accessibilityRole="button">
              {testing ? <ActivityIndicator color={colors.white} /> : <Text style={styles.testText}>Send a test now</Text>}
            </Pressable>
            {result ? (
              <Text style={styles.result} accessibilityLiveRegion="polite">{result}</Text>
            ) : null}
          </View>
        </ScrollView>
      ) : (
        <ActivityIndicator style={styles.flex} size="large" color={colors.primaryText} />
      )}
      <Pressable style={styles.skip} onPress={() => router.back()} accessibilityRole="button">
        <Text style={styles.skipText}>{shown?.problems.length === 0 ? 'Done' : 'Skip for now'}</Text>
      </Pressable>
    </SafeAreaView>
  );
}

/** The alarm for new orders: what the phone holds back, the sound, and a test. */
function AlarmCard({ status, onChange }: { status: AlarmStatus; onChange: () => void }) {
  const problems = alarmProblems(status);
  return (
    <View style={styles.card}>
      {ALARM_CHECKS.map((id) => {
        const bad = problems.includes(id);
        const text = ALARM_TEXT[id];
        return (
          <View key={id} style={styles.item}>
            <Ionicons name={bad ? 'alert-circle' : 'checkmark-circle'} size={26} color={bad ? colors.warningText : colors.successText} />
            <View style={styles.flex}>
              <Text style={styles.title}>{text.title}</Text>
              <Text style={styles.body}>{bad ? text.bad : text.good}</Text>
              {bad ? (
                <Pressable style={styles.fix} onPress={() => alarm?.openSetting(id)} accessibilityRole="button">
                  <Text style={styles.fixText}>{text.fix}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      })}
      <Text style={styles.title}>Sound for new orders</Text>
      <View style={styles.sounds} accessibilityRole="radiogroup">
        {SOUNDS.map((s) => {
          const on = status.sound === s.id;
          return (
            <Pressable
              key={s.id}
              style={[styles.sound, on && styles.soundOn]}
              onPress={() => {
                alarm?.setSound(s.id);
                onChange();
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
            >
              <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.onPrimarySoft : colors.textMuted} />
              <Text style={[styles.soundText, on && styles.soundTextOn]}>{s.name}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.body}>An order for you rings until you open it, for up to 3 minutes, also when the phone is silent or locked.</Text>
      <Pressable style={styles.test} onPress={() => alarm?.test()} accessibilityRole="button">
        <Text style={styles.testText}>Test the alarm</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  scroll: { padding: spacing.md, gap: spacing.md },
  lead: { fontSize: font.size.md, color: colors.text, lineHeight: 22 },
  card: { backgroundColor: colors.card, borderRadius: radius.md, padding: spacing.md, gap: spacing.md, ...shadow.card },
  item: { flexDirection: 'row', gap: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.md },
  title: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.text },
  body: { fontSize: font.size.sm, color: colors.textMuted, lineHeight: 20 },
  fix: {
    alignSelf: 'flex-start',
    minHeight: TOUCH,
    justifyContent: 'center',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  fixText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.primaryText },
  sounds: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  sound: {
    flexGrow: 1,
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  soundOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  soundText: { fontSize: font.size.md, color: colors.text, flexShrink: 1 },
  soundTextOn: { color: colors.onPrimarySoft, fontWeight: font.weight.semibold },
  test: { minHeight: 52, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  testText: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.white, textAlign: 'center' },
  result: { fontSize: font.size.md, color: colors.text, lineHeight: 22 },
  skip: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderTopColor: colors.border },
  skipText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.textMuted },
});
