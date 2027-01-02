/**
 * The building blocks of every screen of Flavrly Kitchen. Screens use these and the tokens of lib/theme; a screen that
 * needs something else adds it here only when two screens use it.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View,
  type GestureResponderEvent, type PressableProps, type StyleProp, type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut, FadeOutUp, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { radius, space, TOUCH, TOUCH_MAIN, useTheme, type Palette, type Tone } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import type { ApiError } from '@/lib/api';
import { ago } from '@/lib/format';

export type IconName = keyof typeof Ionicons.glyphMap;

// ── Text ────────────────────────────────────────────────────────────────────
const TYPE = {
  display: { fontSize: 32, lineHeight: 42, fontFamily: 'PlusJakartaSans_700Bold' },
  title: { fontSize: 24, lineHeight: 33, fontFamily: 'PlusJakartaSans_700Bold' },
  heading: { fontSize: 20, lineHeight: 28, fontFamily: 'PlusJakartaSans_700Bold' },
  body: { fontSize: 17, lineHeight: 25, fontFamily: 'PlusJakartaSans_500Medium' },
  strong: { fontSize: 17, lineHeight: 25, fontFamily: 'PlusJakartaSans_700Bold' },
  small: { fontSize: 15, lineHeight: 22, fontFamily: 'PlusJakartaSans_500Medium' },
} as const;
/** `translate="no"` on names, addresses and everything a person wrote. */
export function Txt({ v = 'body', color, style, num, ...p }: TextProps & { v?: keyof typeof TYPE; color?: keyof Palette; num?: boolean }) {
  const { c } = useTheme();
  return <Text maxFontSizeMultiplier={1.5} {...p} style={[TYPE[v], { color: c[color ?? 'text'] }, num && { fontVariant: ['tabular-nums'] }, style]} />;
}

// ── Press ───────────────────────────────────────────────────────────────────
const Press = Animated.createAnimatedComponent(Pressable);
/** Anything that is pressed: a small spring, a ripple and touch feedback. */
export function Tap({ style, onPress, feel = 'press', disabled, children, ...p }: Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; feel?: keyof typeof haptic | 'none'; children?: ReactNode }) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Press
      accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} {...p} disabled={disabled}
      android_ripple={{ color: c.primarySoft, foreground: true }}
      onPressIn={() => { if (!still) s.set(withSpring(0.97, { duration: 120 })); }}
      onPressOut={() => s.set(withSpring(1, { duration: 200 }))}
      onPress={(e) => { if (feel !== 'none') haptic[feel](); onPress?.(e); }}
      style={[{ overflow: 'hidden' }, style, anim, disabled && { opacity: 0.45 }]}
    >{children}</Press>
  );
}

/** `main`: the one thing to do on a card, seen from a distance. */
export function Button({ title, label, onPress, kind = 'primary', icon, busy, disabled, style, main }: {
  title: string; /** For the screen reader, when the title alone does not say which order. */ label?: string; onPress: () => void; kind?: 'primary' | 'soft' | 'outline' | 'danger' | 'success' | 'plain'; icon?: IconName; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; main?: boolean;
}) {
  const { c } = useTheme();
  const bg = { primary: c.primary, soft: c.primarySoft, outline: c.card, danger: c.danger, success: c.success, plain: 'transparent' }[kind];
  const fg = { primary: c.onPrimary, soft: c.onPrimarySoft, outline: c.text, danger: c.card, success: c.card, plain: c.primary }[kind];
  return (
    <Tap onPress={onPress} disabled={disabled || busy} accessibilityLabel={label ?? title} accessibilityState={{ busy: !!busy, disabled: !!(disabled || busy) }}
      style={[{ minHeight: main ? TOUCH_MAIN : TOUCH, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm }, kind === 'outline' && { borderWidth: 1.5, borderColor: c.border }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={main ? 30 : 22} color={fg} /> : null}
      <Text maxFontSizeMultiplier={1.5} style={[main ? TYPE.title : TYPE.strong, { color: fg, flexShrink: 1, textAlign: 'center' }]}>{title}</Text>
    </Tap>
  );
}

export function IconButton({ icon, label, onPress, tone, dot }: { icon: IconName; label: string; onPress: () => void; tone?: Tone; dot?: boolean }) {
  const { c, tone: T } = useTheme();
  const k = tone && T(tone);
  return (
    <Tap onPress={onPress} accessibilityLabel={label} style={{ width: TOUCH, height: TOUCH, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: k?.bg ?? 'transparent' }}>
      <Ionicons name={icon} size={28} color={k?.fg ?? c.text} />
      {dot && <View style={{ position: 'absolute', top: 11, right: 11, width: 9, height: 9, borderRadius: 5, backgroundColor: c.primary, borderWidth: 1.5, borderColor: c.bg }} />}
    </Tap>
  );
}

// ── Surfaces ────────────────────────────────────────────────────────────────
export function Card({ children, style, onPress, label, tone }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; label?: string; tone?: Tone }) {
  const { c, tone: T } = useTheme();
  const s: StyleProp<ViewStyle> = [{ backgroundColor: tone ? T(tone).bg : c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: tone ? 'transparent' : c.border, padding: space.lg, gap: space.sm }, style];
  return onPress ? <Tap onPress={onPress} accessibilityLabel={label} style={s}>{children}</Tap> : <View style={s}>{children}</View>;
}

export function Badge({ text, tone = 'neutral', icon }: { text: string; tone?: Tone; icon?: IconName }) {
  const k = useTheme().tone(tone);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: k.bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
      {icon && <Ionicons name={icon} size={18} color={k.fg} />}
      <Text maxFontSizeMultiplier={1.5} style={[TYPE.small, { color: k.fg }]}>{text}</Text>
    </View>
  );
}

/** One line of a list or a setting. `right` may be text, a Badge or a Switch. */
export function Row({ title, sub, icon, tone = 'neutral', right, onPress, raw }: { title: string; sub?: string; icon?: IconName; tone?: Tone; right?: ReactNode; onPress?: () => void; /** Title and sub are names, not texts of the app. 'title': only the title. */ raw?: boolean | 'title' }) {
  const { c, tone: T } = useTheme();
  const k = T(tone);
  const body = (
    <>
      {icon && <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: k.bg, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={20} color={k.fg} /></View>}
      <View style={{ flex: 1, gap: 1 }}>
        <Txt v="strong" translate={raw ? 'no' : undefined}>{title}</Txt>
        {sub ? <Txt v="small" color="muted" translate={raw === true ? 'no' : undefined}>{sub}</Txt> : null}
      </View>
      {typeof right === 'string' ? <Txt v="strong" num>{right}</Txt> : right}
      {onPress && <Ionicons name="chevron-forward" size={18} color={c.muted} />}
    </>
  );
  const s: ViewStyle = { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm };
  return onPress ? <Tap onPress={onPress} accessibilityLabel={sub ? `${title}, ${sub}` : title} style={s}>{body}</Tap> : <View style={s}>{body}</View>;
}

export function Toggle({ title, sub, value, onChange, disabled }: { title: string; sub?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { c } = useTheme();
  return <Row title={title} sub={sub} right={<Switch accessibilityLabel={title} value={value} disabled={disabled} trackColor={{ true: c.primary, false: c.border }} thumbColor="#fff" onValueChange={(v) => { haptic[v ? 'on' : 'off'](); onChange(v); }} />} />;
}

/** Choices beside each other; scrolls sideways. */
export function Chips<T extends string>({ items, value, onChange }: { items: { id: T; label: string; count?: number; /** The label is a name, not a text of the app. */ raw?: boolean; /** Something in it waits for the kitchen. */ alert?: boolean }[]; value: T; onChange: (v: T) => void }) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }} accessibilityRole="tablist">
      {items.map((i) => {
        const on = i.id === value;
        return (
          <Tap key={i.id} feel="select" accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(i.id)}
            style={{ minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center', paddingHorizontal: space.lg, borderRadius: radius.pill, flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: on ? c.primary : c.card, borderWidth: 1.5, borderColor: on ? c.primary : i.alert ? c.danger : c.border }}>
            {i.alert && <Ionicons name="notifications" size={18} color={on ? c.onPrimary : c.danger} />}
            <Text maxFontSizeMultiplier={1.5} translate={i.raw ? 'no' : undefined} style={[TYPE.strong, { color: on ? c.onPrimary : c.text }]}>{i.label}</Text>
            {i.count !== undefined && <Text maxFontSizeMultiplier={1.5} style={[TYPE.small, { color: on ? c.onPrimary : c.muted, fontVariant: ['tabular-nums'] }]}>{i.count}</Text>}
          </Tap>
        );
      })}
    </ScrollView>
  );
}

// ── Input ───────────────────────────────────────────────────────────────────
export function Field({ label, error, hint, style, ...p }: TextInputProps & { label: string; error?: string | null; hint?: string }) {
  const { c } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt v="small">{label}</Txt>
      <TextInput accessibilityLabel={label} placeholderTextColor={c.muted} {...p} maxFontSizeMultiplier={1.5}
        onFocus={(e) => { setFocus(true); p.onFocus?.(e); }} onBlur={(e) => { setFocus(false); p.onBlur?.(e); }}
        style={[TYPE.body, { minHeight: 60, borderRadius: radius.md, borderWidth: focus ? 2 : 1, borderColor: error ? c.danger : focus ? c.primary : c.border, backgroundColor: c.card, color: c.text, paddingHorizontal: focus ? space.lg - 1 : space.lg, paddingVertical: space.md }, style]} />
      {error ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{error}</Txt> : hint ? <Txt v="small" color="muted">{hint}</Txt> : null}
    </View>
  );
}

export function SearchField({ value, onChangeText, placeholder, ref }: { ref?: Ref<ComponentRef<typeof TextInput>>; value: string; onChangeText: (v: string) => void; placeholder: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: TOUCH, borderRadius: radius.pill, backgroundColor: c.sunken, paddingLeft: space.lg }}>
      <Ionicons name="search" size={18} color={c.muted} />
      <TextInput ref={ref} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={c.muted} accessibilityLabel={placeholder} autoCorrect={false} returnKeyType="search" style={[TYPE.body, { flex: 1, color: c.text, paddingHorizontal: space.sm }]} />
      {value ? <IconButton icon="close-circle" label="Clear the search" onPress={() => onChangeText('')} /> : null}
    </View>
  );
}

// ── States ──────────────────────────────────────────────────────────────────
export function Skeleton({ height = 92, count = 4 }: { height?: number; count?: number }) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const o = useSharedValue(1);
  useEffect(() => { if (!still) o.set(withRepeat(withTiming(0.45, { duration: 700 }), -1, true)); }, [still, o]);
  const s = useAnimatedStyle(() => ({ opacity: o.value }));
  return <View accessibilityLabel="Loading" accessible style={{ gap: space.md }}>{Array.from({ length: count }, (_, i) => <Animated.View key={i} style={[{ height, borderRadius: radius.lg, backgroundColor: c.sunken }, s]} />)}</View>;
}

export function Empty({ icon = 'checkmark-done-outline', title, body, action }: { icon?: IconName; title: string; body?: string; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <Animated.View entering={FadeIn} style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.xxl * 1.5, paddingHorizontal: space.xl }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={32} color={c.onPrimarySoft} /></View>
      <Txt v="heading" style={{ textAlign: 'center' }}>{title}</Txt>
      {body ? <Txt color="muted" style={{ textAlign: 'center' }}>{body}</Txt> : null}
      {action}
    </Animated.View>
  );
}

// ── Screen ──────────────────────────────────────────────────────────────────
interface Loaded { data: unknown; at?: number; error?: ApiError; loading: boolean; refreshing: boolean; refresh: () => void }
/**
 * A screen: header, body, and the loading, failed and old-data states of `load` (from useLoad), so no screen shows
 * an endless spinner or silently shows old numbers. `scroll={false}` for a FlashList or a map; then pass `load.refreshing`
 * and `load.refresh` to the list. `footer` stays above the keyboard and the gesture bar.
 */
export function Screen({ title, sub, back, right, load, scroll = true, footer, children, top }: {
  title?: string; sub?: string; back?: boolean; right?: ReactNode; load?: Loaded; scroll?: boolean; footer?: ReactNode; children?: ReactNode; /** Under the title, does not scroll: chips, search. */ top?: ReactNode;
}) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const router = useRouter();
  const body = load?.loading ? <View style={{ padding: space.lg }}><Skeleton /></View>
    : load && load.data === undefined && load.error
      ? <Empty icon={load.error.offline ? 'cloud-offline-outline' : 'alert-circle-outline'} title={load.error.offline ? 'No connection' : 'This did not load'} body={load.error.message} action={<Button title="Try again" icon="refresh" onPress={load.refresh} busy={load.refreshing} style={{ marginTop: space.sm }} />} />
      : children;
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg, paddingTop: inset.top }}>
      {title !== undefined && (
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingLeft: back ? space.xs : space.lg, paddingRight: space.sm, gap: space.xs }}>
          {back && <IconButton icon="arrow-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}
          <View style={{ flex: 1 }}>
            <Txt v="title" numberOfLines={2} accessibilityRole="header">{title}</Txt>
            {sub ? <Txt v="small" color="muted">{sub}</Txt> : null}
          </View>
          {right}
        </View>
      )}
      {top ? <View style={{ gap: space.sm, paddingBottom: space.sm }}>{top}</View> : null}
      {load?.error && load.data !== undefined && (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', backgroundColor: c.warningSoft, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
          <Ionicons name="cloud-offline-outline" size={16} color={c.warning} />
          <Txt v="small" color="warning" style={{ flex: 1 }}>{`Not up to date. Last loaded ${load.at ? ago(load.at as unknown as string) : 'earlier'}.`}</Txt>
        </View>
      )}
      {scroll
        ? <ScrollView keyboardShouldPersistTaps="handled" refreshControl={load && <RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />} contentContainerStyle={{ width: '100%', maxWidth: 900, alignSelf: 'center', padding: load?.loading ? 0 : space.lg, gap: space.md, paddingBottom: space.xxl + inset.bottom }}>{body}</ScrollView>
        : <View style={{ flex: 1 }}>{body}</View>}
      {footer && !load?.loading ? <View style={{ padding: space.lg, paddingBottom: space.lg + inset.bottom, gap: space.sm, backgroundColor: c.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}

// ── Sheet ───────────────────────────────────────────────────────────────────
/** A panel from below, for choices and short forms. Back and a press outside close it, unless `busy`. */
export function Sheet({ open, onClose, title, children, busy }: { open: boolean; onClose: () => void; title: string; children: ReactNode; busy?: boolean }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const close = () => { if (!busy) onClose(); };
  return (
    <Modal visible={open} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut} style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}><Pressable accessibilityLabel="Close" style={{ flex: 1 }} onPress={close} /></Animated.View>
        <Animated.View entering={FadeInDown.duration(220)} accessibilityViewIsModal style={{ maxHeight: '92%', width: '100%', maxWidth: 680, alignSelf: 'center', backgroundColor: c.raised, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: space.md }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border }} />
          <Txt v="heading" accessibilityRole="header" style={{ paddingHorizontal: space.xl, paddingTop: space.md }}>{title}</Txt>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, gap: space.md, paddingBottom: space.xl + inset.bottom }}>{children}</ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Messages and questions ──────────────────────────────────────────────────
interface Ask { title: string; body?: string; yes: string; no?: string; danger?: boolean; /** Ask for a text, for example the reason of a cancellation. */ reason?: { label: string; min?: number; max?: number } }
interface Feedback {
  /** A short message at the top. Success and failure also feel different. */
  toast: (text: string, tone?: 'success' | 'danger' | 'info') => void;
  /** Resolves to null when the person says no, else to the typed reason ('' when none was asked). */
  ask: (q: Ask) => Promise<string | null>;
}
const Ctx = createContext<Feedback>({ toast: () => {}, ask: async () => null });
export const useFeedback = () => useContext(Ctx);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const { tone: T } = useTheme();
  const inset = useSafeAreaInsets();
  const [msg, setMsg] = useState<{ id: number; text: string; tone: 'success' | 'danger' | 'info' } | null>(null);
  const [q, setQ] = useState<(Ask & { answer: (v: string | null) => void }) | null>(null);
  const [reason, setReason] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const toast = useCallback<Feedback['toast']>((text, tone = 'success') => {
    if (tone === 'success') haptic.done(); else if (tone === 'danger') haptic.refused();
    clearTimeout(timer.current);
    setMsg({ id: Date.now(), text, tone });
    timer.current = setTimeout(() => setMsg(null), tone === 'danger' ? 8000 : 4000);
  }, []);
  const ask = useCallback<Feedback['ask']>((x) => new Promise((answer) => { if (x.danger) haptic.warn(); setReason(''); setQ({ ...x, answer }); }), []);
  const end = (v: string | null) => { q?.answer(v); setQ(null); };
  const short = !!q?.reason && reason.trim().length < (q.reason.min ?? 1);
  const k = T(msg?.tone ?? 'info');
  return (
    <Ctx.Provider value={{ toast, ask }}>
      {children}
      <Sheet open={!!q} onClose={() => end(null)} title={q?.title ?? ''}>
        {q?.body ? <Txt color="muted">{q.body}</Txt> : null}
        {q?.reason && <Field label={q.reason.label} value={reason} onChangeText={setReason} maxLength={q.reason.max ?? 300} multiline autoFocus />}
        <Button title={q?.yes ?? ''} kind={q?.danger ? 'danger' : 'primary'} disabled={short} onPress={() => end(reason.trim())} />
        <Button title={q?.no ?? 'Cancel'} kind="outline" onPress={() => end(null)} />
      </Sheet>
      {msg && (
        <Animated.View key={msg.id} entering={FadeInDown} exiting={FadeOutUp} accessibilityLiveRegion="assertive" style={{ position: 'absolute', left: space.lg, right: space.lg, top: inset.top + space.sm }}>
          <Pressable onPress={() => setMsg(null)} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', backgroundColor: k.bg, borderRadius: radius.md, padding: space.lg, elevation: 6 }}>
            <Ionicons name={msg.tone === 'success' ? 'checkmark-circle' : msg.tone === 'danger' ? 'alert-circle' : 'information-circle'} size={20} color={k.fg} />
            <Text style={[TYPE.strong, { color: k.fg, flex: 1 }]}>{msg.text}</Text>
          </Pressable>
        </Animated.View>
      )}
    </Ctx.Provider>
  );
}

// ── Small parts ─────────────────────────────────────────────────────────────
export function Note({ children, tone = 'warning' }: { children: ReactNode; tone?: 'warning' | 'danger' | 'info' | 'neutral' }) {
  const k = useTheme().tone(tone);
  return <View style={{ backgroundColor: k.bg, borderRadius: radius.md, padding: space.md }}><Txt style={tone !== 'neutral' && { color: k.fg }}>{children}</Txt></View>;
}

/** A line with a tick box. */
export function Tick({ title, sub, on, onPress, raw, radio }: { title: string; sub?: string; on: boolean; onPress: () => void; raw?: boolean; /** One of several. */ radio?: boolean }) {
  const { c } = useTheme();
  return (
    <Tap feel="select" onPress={onPress} accessibilityRole={radio ? 'radio' : 'checkbox'} accessibilityState={{ checked: on }} accessibilityLabel={sub ? `${title}, ${sub}` : title}
      style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
      <Ionicons name={radio ? (on ? 'radio-button-on' : 'radio-button-off') : on ? 'checkmark-circle' : 'ellipse-outline'} size={30} color={on ? c.primary : c.muted} />
      <View style={{ flex: 1 }}>
        <Txt translate={raw ? 'no' : undefined}>{title}</Txt>
        {sub ? <Txt v="small" color="muted">{sub}</Txt> : null}
      </View>
    </Tap>
  );
}

/** From `min` to 100 in steps of 5. `onChange` while it moves, `onDone` when the finger leaves. The buttons are for wet hands. */
export function Slider({ label, value, min = 10, onChange, onDone }: { label: string; value: number; min?: number; onChange: (v: number) => void; onDone: (v: number) => void }) {
  const { c } = useTheme();
  const width = useRef(1);
  const last = useRef(value);
  useEffect(() => { last.current = value; }, [value]);
  const to = (v: number) => {
    const next = Math.min(100, Math.max(min, Math.round(v / 5) * 5));
    if (next !== last.current) { last.current = next; haptic.select(); onChange(next); }
    return next;
  };
  const at = (e: GestureResponderEvent) => to(min + ((100 - min) * (e.nativeEvent.locationX - KNOB / 2)) / (width.current - KNOB));
  const step = (by: number) => onDone(to(value + by));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <IconButton icon="volume-low" label={`${label}: quieter`} onPress={() => step(-10)} />
      <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ min, max: 100, now: value, text: `${value}%` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 10 : -10)}
        onLayout={(e) => { width.current = e.nativeEvent.layout.width; }}
        onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false} onResponderGrant={(e) => { at(e); }} onResponderMove={(e) => { at(e); }} onResponderRelease={(e) => { onDone(at(e)); }}
        style={{ flex: 1, height: TOUCH, justifyContent: 'center' }}>
        <View pointerEvents="none" style={{ height: 14, borderRadius: 7, backgroundColor: c.border, overflow: 'hidden' }}><View style={{ height: 14, width: `${((value - min) / (100 - min)) * 100}%`, backgroundColor: c.primary }} /></View>
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: KNOB }}><View style={{ marginLeft: `${((value - min) / (100 - min)) * 100}%`, width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: c.primary, borderWidth: 4, borderColor: c.card, elevation: 3 }} /></View>
      </View>
      <IconButton icon="volume-high" label={`${label}: louder`} onPress={() => step(10)} />
      <Txt v="heading" num style={{ minWidth: 62, textAlign: 'right' }}>{`${value}%`}</Txt>
    </View>
  );
}
const KNOB = 36;
