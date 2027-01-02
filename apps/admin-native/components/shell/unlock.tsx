/** The keypad, the pattern, and the question that uses them: the lock screen, and a fresh unlock before something that matters. */
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { AccessibilityInfo, AppState, ScrollView, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { Button, Tap, Txt, type IconName } from '@/components/ui';
import { askPhone, checkCode, phoneCan, triesWait, useLock, useSecret, type Phone } from '@/lib/app-lock';
import { haptic } from '@/lib/haptics';
import { joinDot, PIN_LENGTH } from '@/lib/lock-rules';
import { space, useTheme } from '@/lib/theme';

export const bioName = (p: Phone) => (p.face && p.finger ? 'Fingerprint or face' : p.face ? 'Face' : 'Fingerprint');
export const bioIcon = (p: Phone | null): IconName => (p?.face && !p.finger ? 'happy-outline' : 'finger-print');
export function usePhoneCan() {
  const [can, setCan] = useState<Phone | null>(null);
  useEffect(() => { void phoneCan().then(setCan, () => setCan({ screenLock: false, face: false, finger: false })); }, []);
  return can;
}

/** Shakes its content each time `round` grows. */
function Shake({ round, children }: { round: number; children: ReactNode }) {
  const still = useReducedMotion();
  const x = useSharedValue(0);
  useEffect(() => {
    if (round > 0 && !still) x.set(withSequence(...[-12, 12, -8, 8, 0].map((to) => withTiming(to, { duration: 55 }))));
  }, [round, still, x]);
  const s = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return <Animated.View style={[{ alignItems: 'center' }, s]}>{children}</Animated.View>;
}

// ── PIN ─────────────────────────────────────────────────────────────────────
export function PinPad({ onDone, disabled, round, corner }: { onDone: (pin: string) => void; disabled?: boolean; /** Another number: start again. A higher one also shakes. */ round: number; corner?: { icon: IconName; label: string; onPress: () => void } }) {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const [typed, setTyped] = useState({ pin: '', round });
  const pin = typed.round === round ? typed.pin : '';
  const side = Math.min(84, (Math.min(width, 420) - space.xl * 2 - space.lg * 2) / 3);
  const type = (next: string) => {
    setTyped({ pin: next, round });
    if (next.length === PIN_LENGTH) onDone(next);
  };
  const key = { width: side, height: Math.min(side, 76), borderRadius: side / 2, alignItems: 'center', justifyContent: 'center' } as const;
  const digit = (d: string) => (
    <Tap key={d} accessibilityLabel={d} accessibilityRole="keyboardkey" disabled={disabled} onPress={() => { if (pin.length < PIN_LENGTH) type(pin + d); }} style={[key, { backgroundColor: c.sunken }]}>
      <Txt v="display" num translate="no" maxFontSizeMultiplier={1.3}>{d}</Txt>
    </Tap>
  );
  return (
    <View style={{ gap: space.xl, alignItems: 'center' }}>
      <Shake round={round}>
        <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${pin.length} of ${PIN_LENGTH} digits`} style={{ flexDirection: 'row', gap: space.lg }}>
          {Array.from({ length: PIN_LENGTH }, (_, i) => <View key={i} style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: i < pin.length ? c.primary : c.muted, backgroundColor: i < pin.length ? c.primary : 'transparent' }} />)}
        </View>
      </Shake>
      <View style={{ gap: space.md }}>
        {['123', '456', '789'].map((row) => <View key={row} style={{ flexDirection: 'row', gap: space.lg }}>{[...row].map(digit)}</View>)}
        <View style={{ flexDirection: 'row', gap: space.lg }}>
          {corner ? <Tap accessibilityLabel={corner.label} onPress={corner.onPress} style={key}><Ionicons name={corner.icon} size={30} color={c.primary} /></Tap> : <View style={key} />}
          {digit('0')}
          <Tap accessibilityLabel="Delete the last digit" disabled={disabled || !pin} onPress={() => type(pin.slice(0, -1))} onLongPress={() => type('')} style={key}><Ionicons name="backspace-outline" size={28} color={c.text} /></Tap>
        </View>
      </View>
    </View>
  );
}

// ── Pattern ─────────────────────────────────────────────────────────────────
const AnimatedPath = Animated.createAnimatedComponent(Path);
const DOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

function Dot({ i, cell, path, hide }: { i: number; cell: number; path: SharedValue<number[]>; hide?: boolean }) {
  const { c } = useTheme();
  const ring = useAnimatedStyle(() => {
    const on = !hide && path.get().includes(i);
    return { opacity: withTiming(on ? 1 : 0, { duration: 120 }), transform: [{ scale: withSpring(on ? 1 : 0.4, { duration: 220 }) }] };
  });
  const size = cell * 0.62;
  return (
    <View style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: c.primarySoft }, ring]} />
      <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: c.text }} />
    </View>
  );
}

/** `onDone` gets the dots, for example "01258". With a screen reader the dots are buttons. */
export function PatternPad({ onDone, disabled, round, hideLine }: { onDone: (dots: string) => void; disabled?: boolean; round: number; hideLine?: boolean }) {
  const { c } = useTheme();
  const { width, height } = useWindowDimensions();
  const size = Math.min(width - space.xl * 2, height * 0.5, 340);
  const cell = size / 3;
  const path = useSharedValue<number[]>([]);
  const finger = useSharedValue<{ x: number; y: number } | null>(null);
  const [reader, setReader] = useState(false);
  const [chosen, setChosen] = useState<number[]>([]);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setReader);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => sub.remove();
  }, []);
  useEffect(() => { path.set([]); }, [round, path]);

  const finish = (dots: number[]) => onDone(dots.join(''));
  const touch = (e: { x: number; y: number }) => {
    'worklet';
    finger.set({ x: e.x, y: e.y });
    const col = Math.floor(e.x / cell);
    const row = Math.floor(e.y / cell);
    if (col < 0 || col > 2 || row < 0 || row > 2) return;
    // Only near the middle of a field, so that a slanted line does not catch its neighbours.
    if (Math.hypot(e.x - (col + 0.5) * cell, e.y - (row + 0.5) * cell) > cell * 0.36) return;
    const before = path.get();
    const next = joinDot(before, row * 3 + col);
    if (next.length !== before.length) { path.set(next); scheduleOnRN(haptic.select); }
  };
  const begin = (e: { x: number; y: number }) => { 'worklet'; path.set([]); touch(e); };
  const end = () => { 'worklet'; finger.set(null); if (path.get().length) scheduleOnRN(finish, path.get()); };
  const pan = usePanGesture({ enabled: !disabled && !reader, minDistance: 0, onBegin: begin, onUpdate: touch, onFinalize: end });

  const line = useAnimatedProps(() => {
    const at = path.get().map((i) => `${((i % 3) + 0.5) * cell} ${(Math.floor(i / 3) + 0.5) * cell}`);
    const f = finger.get();
    if (f && at.length) at.push(`${f.x} ${f.y}`);
    return { d: at.length > 1 ? `M${at.join('L')}` : 'M0 0' };
  });

  if (reader) {
    return (
      <View style={{ gap: space.md, alignItems: 'center' }}>
        <View style={{ width: size, flexDirection: 'row', flexWrap: 'wrap' }}>
          {DOTS.map((i) => (
            <Tap key={i} feel="select" disabled={disabled} accessibilityLabel={`Dot ${i + 1}`} accessibilityState={{ selected: chosen.includes(i) }} onPress={() => setChosen(joinDot(chosen, i))} style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: chosen.includes(i) ? c.primary : c.text }} />
            </Tap>
          ))}
        </View>
        <Button title="Done" onPress={() => { setChosen([]); finish(chosen); }} disabled={disabled || !chosen.length} style={{ width: size }} />
        <Button title="Start again" kind="plain" onPress={() => setChosen([])} />
      </View>
    );
  }
  return (
    <Shake round={round}>
      {/* A Modal is a window of its own, where gestures need their own root. */}
      <GestureHandlerRootView style={{ width: size, height: size }}>
        <GestureDetector gesture={pan}>
          <View collapsable={false} accessible accessibilityLabel="Pattern of nine dots" style={{ width: size, height: size, flexDirection: 'row', flexWrap: 'wrap', opacity: disabled ? 0.45 : 1 }}>
            {DOTS.map((i) => <Dot key={i} i={i} cell={cell} path={path} hide={hideLine} />)}
            {!hideLine && (
              <Svg width={size} height={size} pointerEvents="none" style={{ position: 'absolute' }}>
                <AnimatedPath animatedProps={line} stroke={c.primary} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </Svg>
            )}
          </View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Shake>
  );
}

// ── The question ────────────────────────────────────────────────────────────
const countdown = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Head above, what is pressed below, within reach of one thumb. */
export function LockPage({ head, children }: { head: ReactNode; children: ReactNode }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', padding: space.xl, paddingTop: inset.top + space.xl, paddingBottom: inset.bottom + space.lg }}>
      <View style={{ flexGrow: 1, width: '100%', maxWidth: 440, alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingBottom: space.xl }}>{head}</View>
      <View style={{ width: '100%', maxWidth: 440, gap: space.md, alignItems: 'center' }}>{children}</View>
    </ScrollView>
  );
}

/** Asks with the chosen method. `onGone`: that was the last try. */
export function Unlock({ head, onDone, onGone, children }: { head: ReactNode; onDone: () => void; onGone: () => void; children?: ReactNode }) {
  const lock = useLock();
  const can = usePhoneCan();
  useSecret('unlock');
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [wait, setWait] = useState(triesWait);
  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setWait(triesWait()), 500);
    return () => clearInterval(timer);
  }, [waiting]);

  const byPhone = lock?.method === 'phone';
  const ask = async () => { if (await askPhone('Open Flavrly Admin', !byPhone)) { haptic.done(); onDone(); } };
  const first = useEffectEvent(() => { if (AppState.currentState === 'active' && (byPhone || lock?.bio)) void ask(); });
  useEffect(() => { first(); }, []);

  const check = async (code: string) => {
    setBusy(true);
    const r = await checkCode(code).catch(() => null);
    setBusy(false);
    if (r?.ok) { haptic.done(); return onDone(); }
    haptic.refused();
    setRound((n) => n + 1);
    if (!r) return setWrong('This phone could not check it. Try again.');
    if (r.left === 0) return onGone();
    setWait(r.wait);
    setWrong(r.left === 1 ? 'Wrong. One try left, then this phone is signed out.' : `Wrong. ${r.left} tries left, then this phone is signed out.`);
  };

  const pad = { onDone: (code: string) => void check(code), disabled: busy || waiting, round };
  return (
    <LockPage head={head}>
      <View accessibilityLiveRegion="assertive" style={{ minHeight: 44, justifyContent: 'center' }}>
        {wrong ? <Txt v="small" color="danger" style={{ textAlign: 'center' }}>{wrong}</Txt> : null}
        {waiting ? <Txt v="strong" num style={{ textAlign: 'center' }}>{`Try again in ${countdown(wait)}`}</Txt> : null}
      </View>
      {lock?.method === 'pattern' ? <PatternPad {...pad} hideLine={lock.hideLine} />
        : lock?.method === 'pin' ? <PinPad {...pad} corner={lock.bio && can ? { icon: bioIcon(can), label: bioName(can), onPress: () => void ask() } : undefined} /> : null}
      {byPhone || (lock?.method === 'pattern' && lock.bio && can)
        ? <Button title={byPhone || !can ? 'Unlock' : bioName(can)} icon={bioIcon(can)} kind={byPhone ? 'primary' : 'soft'} onPress={() => void ask()} style={{ alignSelf: 'stretch' }} /> : null}
      {children}
    </LockPage>
  );
}
