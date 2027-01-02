/** Around every screen of an area: the side menu, and the floating button with the quick actions. */
import { useEffect, useState, type ReactNode } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { usePathname } from 'expo-router';
import { areasFor } from '@/lib/areas';
import { haptic } from '@/lib/haptics';
import { useSession } from '@/lib/session';
import { closeMenu, openMenu, resetQuickScroll, useMenuOpen, useMenuPlace } from '@/lib/shell-state';
import { useTheme } from '@/lib/theme';
import { QuickActions } from './quick-actions';
import { Rail, SideMenu } from './side-menu';

/** A drag to the right that starts here opens the menu. Android keeps the outermost strip for its own back gesture, so this reaches further in. */
const EDGE = 72;
const DOCKED = 300;
const MS = 230;

const settled = (open: boolean, before: boolean) => {
  if (open !== before) haptic.select();
  if (open) { Keyboard.dismiss(); openMenu(); } else closeMenu();
};

export function Frame({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const { me } = useSession();
  const place = useMenuPlace();
  const path = usePathname();
  const open = useMenuOpen() && place !== 'full';
  const [quick, setQuick] = useState(false);
  const width = Math.min(340, useWindowDimensions().width * 0.86);
  const onTab = !!me && areasFor(me).some((a) => a.tab && a.to === path);

  // The menu is drawn soon after the first screen, so the first drag already finds it.
  const [ready, setReady] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setReady(true), 600); return () => clearTimeout(timer); }, []);

  /** 0 closed, 1 open. Everything that moves reads it on the UI thread. */
  const at = useSharedValue(0);
  const from = useSharedValue(0);
  useEffect(() => { at.set(withTiming(open ? 1 : 0, { duration: MS })); }, [open, at]);
  useEffect(() => () => closeMenu(), []);
  useEffect(() => resetQuickScroll(), [path]);
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { closeMenu(); return true; });
    return () => sub.remove();
  }, [open]);

  // Worklets cannot take a spread object, so both drags name the three steps.
  const grab = () => { 'worklet'; from.set(at.get()); };
  const drag = (e: { translationX: number }) => { 'worklet'; at.set(Math.max(0, Math.min(1, from.get() + e.translationX / width))); };
  const letGo = (e: { velocityX: number }) => {
    'worklet';
    const to = Math.abs(e.velocityX) > 500 ? e.velocityX > 0 : at.get() > 0.5;
    at.set(withTiming(to ? 1 : 0, { duration: MS * 0.8 }));
    scheduleOnRN(settled, to, from.get() > 0.5);
  };
  const pull = usePanGesture({ enabled: place !== 'full' && onTab && !open && !quick && ready, hitSlop: { left: 0, width: EDGE }, activeOffsetX: 14, failOffsetY: [-12, 12], onActivate: grab, onUpdate: drag, onDeactivate: letGo });
  const push = usePanGesture({ enabled: open, activeOffsetX: -14, failOffsetY: [-12, 12], onActivate: grab, onUpdate: drag, onDeactivate: letGo });

  const page = useAnimatedStyle(() => ({ transform: [{ translateX: at.get() * 24 }, { scale: 1 - at.get() * 0.04 }] }));
  const panel = useAnimatedStyle(() => ({ elevation: at.get() > 0 ? 12 : 0, transform: [{ translateX: (at.get() - 1) * width }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: at.get() }));
  const behind = open || quick;

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.sunken }}>
      {place === 'rail' && <Rail />}
      {place === 'full' && <View style={{ width: DOCKED, borderRightWidth: 1, borderRightColor: c.border }}><SideMenu docked /></View>}
      <View style={{ flex: 1 }}>
        <GestureDetector gesture={pull}>
          <Animated.View collapsable={false} style={[{ flex: 1 }, page]} importantForAccessibility={behind ? 'no-hide-descendants' : 'auto'}>{children}</Animated.View>
        </GestureDetector>
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill} importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}>
          <QuickActions open={quick} setOpen={setQuick} onTab={onTab && place === 'hidden'} />
        </View>
      </View>
      {place !== 'full' && (ready || open) && (
        <GestureDetector gesture={push}>
          <View pointerEvents={open ? 'auto' : 'none'} collapsable={false} style={StyleSheet.absoluteFill} accessibilityViewIsModal={open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, scrim]}><Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel="Close the menu" onPress={closeMenu} /></Animated.View>
            <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width, backgroundColor: c.card }, panel]}><SideMenu /></Animated.View>
          </View>
        </GestureDetector>
      )}
    </View>
  );
}
