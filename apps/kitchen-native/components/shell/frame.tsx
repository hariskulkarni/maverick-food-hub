/** Around every screen: the bar with connection, alarm and clock, everything that is wrong or waits, and the way to the other screens. */
import { useEffect, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { Button, Tap, Txt, type IconName } from '@/components/ui';
import { PROBLEM, ringTitle } from '@/lib/alarm-words';
import { STALE_MS, useBoard } from '@/lib/board';
import { ago, clock } from '@/lib/format';
import { useNow } from '@/lib/now';
import { inColumn } from '@/lib/orders';
import { useSession } from '@/lib/session';
import { radius, space, TOUCH, useTheme, type Tone } from '@/lib/theme';
import * as alarm from '@/modules/kitchen-alarm';

const PLACES: { to: '/board' | '/dishes' | '/sounds' | '/about'; label: string; icon: IconName }[] = [
  { to: '/board', label: 'Orders', icon: 'receipt' },
  { to: '/dishes', label: 'Dishes', icon: 'restaurant' },
  { to: '/sounds', label: 'Sounds and alerts', icon: 'volume-high' },
  { to: '/about', label: 'About', icon: 'information-circle' },
];

/** The board is always below the other screens, so "back" ends there. */
export function useGo() {
  const router = useRouter();
  const path = usePathname();
  return (to: string) => {
    if (to === path) return;
    if (to === '/board') router.dismissTo('/board');
    else if (path === '/board') router.push(to as '/');
    else router.replace(to as '/');
  };
}

/** One repair for each problem, from wherever it is shown. */
export function useRepair() {
  const { reload: session } = useSession();
  const { reload } = useBoard();
  return (p: alarm.Problem) => {
    if (p === 'signedOut') void session();
    else if (p === 'offline') { alarm.refresh(); void reload(); }
    else alarm.fix(p);
  };
}

export function Frame({ children }: { children: ReactNode }) {
  useKeepAwake();
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= 760;
  const now = useNow();
  const { at, error } = useBoard();
  const state = alarm.useAlarmState();
  const go = useGo();
  const late = !!at && now - at > STALE_MS;
  const connected = !late && !(error && !at);
  const good = state.available && state.running && state.problems.length === 0;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ backgroundColor: c.card, paddingTop: inset.top, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <View style={{ minHeight: 64, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.xs }}>
          {wide && <Places row />}
          <View style={{ flexGrow: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: wide ? 'flex-end' : 'space-between', gap: space.sm }}>
            <State tight={!wide} icon={connected ? 'cloud-done' : 'cloud-offline'} tone={connected ? 'success' : 'danger'} text={!at && !error ? 'Connecting' : connected ? 'Connected' : 'No connection'} />
            <Tap onPress={() => go('/check')} accessibilityHint="Opens the alarm check" style={{ borderRadius: radius.pill, minHeight: TOUCH, justifyContent: 'center' }}>
              <State tight={!wide} icon={good ? 'notifications' : 'notifications-off'} tone={good ? 'success' : 'danger'} text={!good ? 'Alarm problem' : state.quietFor > 0 ? 'Alarm quiet' : 'Alarm on'} />
            </Tap>
            <Txt v={wide ? 'title' : 'heading'} num>{clock(new Date(now))}</Txt>
          </View>
        </View>
      </View>
      <Waiting />
      <Notices />
      <Problems boardLate={late || (!!error && !!at)} />
      <View style={{ flex: 1 }}>
        <SafeAreaInsetsContext.Provider value={{ top: 0, left: 0, right: 0, bottom: wide ? inset.bottom : 0 }}>{children}</SafeAreaInsetsContext.Provider>
      </View>
      {!wide && <View style={{ backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.border, paddingBottom: inset.bottom }}><Places /></View>}
    </View>
  );
}

function State({ icon, tone, text, tight }: { icon: IconName; tone: Tone; text: string; /** All three beside each other on a phone. */ tight: boolean }) {
  const k = useTheme().tone(tone);
  return (
    <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: k.bg, borderRadius: radius.pill, paddingHorizontal: tight ? space.sm : space.md, minHeight: 40 }}>
      <Ionicons name={icon} size={20} color={k.fg} />
      <Txt v="small" style={{ color: k.fg }}>{text}</Txt>
    </View>
  );
}

function Places({ row }: { row?: boolean }) {
  const { c } = useTheme();
  const path = usePathname();
  const go = useGo();
  const { data } = useBoard();
  const fresh = data ? inColumn(data.orders, 'new').length : 0;
  const here = (to: string) => path.startsWith(to) || (to === '/about' && path.startsWith('/help')) || (to === '/sounds' && path === '/check');
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: row ? space.xs : 0 }}>
      {PLACES.map((p) => {
        const on = here(p.to);
        return (
          <Tap key={p.to} feel="select" onPress={() => go(p.to)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={p.label}
            style={[{ minHeight: row ? TOUCH : 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' }, row ? { flexDirection: 'row', gap: 6, paddingHorizontal: space.md, backgroundColor: on ? c.primarySoft : undefined } : { flex: 1 }]}>
            <Ionicons name={p.icon} size={24} color={on ? c.primary : c.muted} />
            <Txt v="small" numberOfLines={2} style={{ textAlign: 'center' }} color={on ? 'primary' : 'muted'}>{p.label}</Txt>
            {p.to === '/board' && fresh > 0 && <View style={[{ minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center' }, !row && { position: 'absolute', top: 2, right: '18%' }]}><Txt v="small" num maxFontSizeMultiplier={1} style={{ color: c.card }}>{fresh}</Txt></View>}
          </Tap>
        );
      })}
    </View>
  );
}

/** Red and breathing while something rings or an order waits; nothing at all when the kitchen is quiet. */
function Waiting() {
  const { c } = useTheme();
  const go = useGo();
  const onBoard = usePathname() === '/board';
  const { data } = useBoard();
  const { ringing, waiting, quietFor, test } = alarm.useAlarmState();
  const still = useReducedMotion();
  const count = data ? inColumn(data.orders, 'new').length : waiting;
  const shown = test || count > 0 || !!ringing;
  const o = useSharedValue(1);
  useEffect(() => {
    if (shown && !still) o.set(withRepeat(withTiming(0.72, { duration: 650 }), -1, true));
    else { cancelAnimation(o); o.set(1); }
  }, [shown, still, o]);
  const pulse = useAnimatedStyle(() => ({ opacity: o.value }));
  if (!shown) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="assertive" style={{ paddingHorizontal: space.md, paddingVertical: space.sm, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
      <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: c.danger }, pulse]} />
      <Ionicons name="notifications" size={30} color={c.card} />
      <Txt v="title" style={{ color: c.card, flexGrow: 1, flexShrink: 1, flexBasis: 200 }}>{test ? 'This is a test' : count > 0 ? `New orders: ${count}` : ringing ? ringTitle(ringing) : ''}</Txt>
      {test ? <Button kind="outline" icon="stop" title="Stop the test" onPress={() => alarm.stopSound()} />
        : quietFor > 0 ? <Button kind="outline" icon="volume-high" title="Ring again" onPress={() => alarm.quiet(0)} />
        : ringing ? <Button kind="outline" icon="volume-mute" title="Quiet for 1 minute" onPress={() => alarm.quiet(60)} /> : null}
      {count > 0 && !onBoard && <Button kind="outline" icon="receipt" title="Show the orders" onPress={() => go('/board')} />}
    </View>
  );
}

function Strip({ tone, icon, text, children }: { tone: Tone; icon: IconName; text: string; children?: ReactNode }) {
  const k = useTheme().tone(tone);
  return (
    <Animated.View entering={FadeIn} accessibilityRole="alert" accessibilityLiveRegion="assertive" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, backgroundColor: k.bg, paddingHorizontal: space.md, paddingVertical: space.xs }}>
      <Ionicons name={icon} size={26} color={k.fg} />
      <Txt v="strong" style={{ color: k.fg, flexGrow: 1, flexShrink: 1, flexBasis: 200 }}>{text}</Txt>
      {children}
    </Animated.View>
  );
}

function Notices() {
  const { notices, seen } = useBoard();
  return notices.slice(0, 2).map((n) => <Strip key={n.id} tone={n.tone} icon={n.icon} text={n.text}><Button kind="outline" icon="checkmark" title="Seen" label={`Seen: ${n.order.code}`} onPress={() => seen(n.id)} /></Strip>);
}

function Problems({ boardLate }: { boardLate: boolean }) {
  const go = useGo();
  const repair = useRepair();
  const now = useNow();
  const { at, error, reload } = useBoard();
  const { available, problems } = alarm.useAlarmState();
  // The old board is the clearer sentence of the two.
  const open = problems.filter((p) => !(p === 'offline' && boardLate));
  const first = open[0];
  return (
    <>
      {boardLate && <Strip tone="danger" icon="cloud-offline" text={`Not up to date. These orders are from ${ago(new Date(at), now)}. ${error?.offline === false ? 'Flavrly does not answer.' : 'Check the Wi-Fi.'}`}><Button kind="outline" icon="refresh" title="Try again" onPress={() => { alarm.refresh(); void reload(); }} /></Strip>}
      {!available ? <Strip tone="danger" icon="notifications-off" text="This version of the app has no alarm. Orders do not ring here." />
        : first ? (
          <Strip tone="danger" icon="warning" text={PROBLEM[first].bad}>
            <Button kind="danger" title={PROBLEM[first].fix} onPress={() => repair(first)} />
            {open.length > 1 && <Button kind="outline" title={`Show all ${open.length} problems`} onPress={() => go('/check')} />}
          </Strip>
        ) : null}
    </>
  );
}
