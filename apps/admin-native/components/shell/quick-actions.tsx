import { useEffect, useState } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut, useAnimatedStyle, useDerivedValue, withTiming, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Tap, Txt } from '@/components/ui';
import { standardActions } from '@/lib/areas';
import { haptic } from '@/lib/haptics';
import { useSession } from '@/lib/session';
import { useBarHeight, useFrontActions, useHasFooter, useSmallButton, type QuickAction } from '@/lib/shell-state';
import { radius, space, useTheme } from '@/lib/theme';
import { useGo } from './go';

const SIZE = 60;
/** All actions are there within 250 ms, however many there are. */
const delay = (i: number, n: number) => Math.min(35, 100 / n) * i;

/** The floating button. `onTab`: the tab bar is below it. */
export function QuickActions({ open, setOpen, onTab }: { open: boolean; setOpen: (v: boolean) => void; onTab: boolean }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const { me } = useSession();
  const path = usePathname();
  const go = useGo();
  const own = useFrontActions();
  const footer = useHasFooter();
  const small = useSmallButton();
  const bar = useBarHeight();
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setTyping(true)), Keyboard.addListener('keyboardDidHide', () => setTyping(false))];
    return () => subs.forEach((s) => s.remove());
  }, []);
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setOpen(false); return true; });
    return () => sub.remove();
  }, [open, setOpen]);

  const size = useDerivedValue(() => withTiming(small && !open ? 0.8 : 1, { duration: 160 }), [small, open]);
  const turn = useDerivedValue(() => withTiming(open ? 1 : 0, { duration: 180 }), [open]);
  const shrink = useAnimatedStyle(() => ({ transform: [{ scale: size.get() }] }));
  const rotate = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 45}deg` }] }));

  const actions: QuickAction[] = own === undefined
    ? (me ? standardActions(me, path) : []).map((x) => ({ icon: x.icon, label: x.label, onPress: () => go(x.to) }))
    : own ?? [];
  const hidden = footer || typing || actions.length === 0;
  useEffect(() => { if (hidden && open) setOpen(false); }, [hidden, open, setOpen]);
  if (hidden) return null;

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {open && (
        <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)} style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}>
          <Pressable style={{ flex: 1 }} accessibilityLabel="Close" accessibilityRole="button" onPress={() => setOpen(false)} />
        </Animated.View>
      )}
      <View pointerEvents="box-none" style={{ position: 'absolute', right: space.lg, left: space.lg, bottom: (onTab ? bar : inset.bottom) + space.lg, alignItems: 'flex-end', gap: space.md }}>
        {open && actions.map((a, i) => (
          <Animated.View key={a.label} entering={FadeInDown.delay(delay(actions.length - 1 - i, actions.length)).duration(140)} exiting={FadeOut.duration(80)}>
            <Tap accessibilityLabel={a.label} onPress={() => { setOpen(false); a.onPress(); }}
              style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingRight: space.md, paddingVertical: space.sm, borderRadius: radius.pill, backgroundColor: c.raised, elevation: 4 }}>
              <Txt v="strong" style={{ flexShrink: 1 }}>{a.label}</Txt>
              <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={a.icon} size={20} color={c.onPrimarySoft} /></View>
            </Tap>
          </Animated.View>
        ))}
        <Animated.View entering={ZoomIn.duration(160)} exiting={ZoomOut.duration(120)} style={shrink}>
          <Tap feel="none" accessibilityLabel={open ? 'Close quick actions' : 'Quick actions'} accessibilityState={{ expanded: open }} onPress={() => { haptic[open ? 'off' : 'on'](); setOpen(!open); }}
            style={{ width: SIZE, height: SIZE, borderRadius: radius.lg, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', elevation: 6 }}>
            <Animated.View style={rotate}><Ionicons name="add" size={30} color={c.onPrimary} /></Animated.View>
          </Tap>
        </Animated.View>
      </View>
    </View>
  );
}
