/** A short list whose rows are put in order: hold the handle and drag, or tap it to choose a place. */
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ChoiceSheet } from '@/components/menu/parts';
import { Tap, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

export interface DragItem { id: string; title: string; sub?: string; right?: ReactNode }
interface Drag { from: SharedValue<number>; to: SharedValue<number>; y: SharedValue<number> }

// shortcut: every row is drawn and the list does not scroll while dragging; fine for some hundred rows, the handle's list moves a row any distance.
export function DragList({ items, onMove, onOpen, disabled }: { items: DragItem[]; onMove: (from: number, to: number) => void; onOpen?: (id: string, index: number) => void; disabled?: boolean }) {
  const [moving, setMoving] = useState<number | null>(null);
  const height = 72 * Math.min(1.6, Math.max(1, useWindowDimensions().fontScale));
  const from = useSharedValue(-1);
  const to = useSharedValue(-1);
  const y = useSharedValue(0);
  const order = items.map((x) => x.id).join();
  // The rows are in their new places now: drop the shifts of the drag in the same frame.
  useLayoutEffect(() => { from.set(-1); to.set(-1); y.set(0); }, [order, from, to, y]);
  const drop = (a: number, b: number) => { if (a === b || b < 0 || b >= items.length) from.set(-1); else onMove(a, b); };
  const moved = moving === null ? undefined : items[moving];
  return (
    <View>
      {items.map((x, i) => <DragRow key={x.id} item={x} index={i} total={items.length} height={height} drag={{ from, to, y }} disabled={!!disabled || items.length < 2} onDrop={drop} onPlace={() => setMoving(i)} onOpen={onOpen && (() => onOpen(x.id, i))} />)}
      <ChoiceSheet open={!!moved} title={moved ? `Move ${moved.title} to place` : ''} value={moving === null ? null : String(moving)} options={items.map((x, i) => ({ id: String(i), label: String(i + 1), sub: x.title }))}
        onClose={() => setMoving(null)} onChange={(v) => { const a = moving; setMoving(null); if (a !== null) drop(a, Number(v)); }} />
    </View>
  );
}

function DragRow({ item: x, index, total, height, drag, disabled, onDrop, onPlace, onOpen }: {
  item: DragItem; index: number; total: number; height: number; drag: Drag; disabled: boolean; onDrop: (from: number, to: number) => void; onPlace: () => void; onOpen?: () => void;
}) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const { from, to, y } = drag;
  const lift = haptic.longPress;
  const tick = haptic.select;
  const pan = usePanGesture({
    enabled: !disabled,
    activateAfterLongPress: 180,
    onActivate: () => { 'worklet'; from.set(index); to.set(index); y.set(0); scheduleOnRN(lift); },
    onUpdate: (e) => {
      'worklet';
      if (from.get() !== index) return;
      y.set(Math.max(-index * height, Math.min((total - 1 - index) * height, e.translationY)));
      const at = index + Math.round(y.get() / height);
      if (at !== to.get()) { to.set(at); scheduleOnRN(tick); }
    },
    onDeactivate: () => {
      'worklet';
      if (from.get() !== index) return;
      const at = to.get();
      y.set((at - index) * height);
      scheduleOnRN(onDrop, index, at);
    },
  });
  const style = useAnimatedStyle(() => {
    const a = from.get();
    if (a === index) return { transform: [{ translateY: y.get() }], zIndex: 2, elevation: 6 };
    const b = to.get();
    const shift = a < 0 ? 0 : index > a && index <= b ? -height : index < a && index >= b ? height : 0;
    return { transform: [{ translateY: a < 0 || still ? shift : withTiming(shift, { duration: 140 }) }], zIndex: 0, elevation: 0 };
  });
  const text = (
    <>
      <Txt v="strong" translate="no" numberOfLines={1}>{x.title}</Txt>
      {x.sub ? <Txt v="small" color="muted" numberOfLines={1}>{x.sub}</Txt> : null}
    </>
  );
  return (
    <Animated.View style={[{ height, flexDirection: 'row', alignItems: 'center', gap: space.xs, backgroundColor: c.card, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, paddingRight: space.md }, style]}>
      <GestureDetector gesture={pan}>
        <Tap onPress={onPlace} disabled={disabled} accessibilityLabel={`Move ${x.title}, number ${index + 1} of ${total}`} style={{ width: TOUCH, height: '100%', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="reorder-three" size={26} color={c.muted} />
        </Tap>
      </GestureDetector>
      {onOpen ? <Tap onPress={onOpen} accessibilityLabel={x.title} accessibilityHint={x.sub} style={{ flex: 1, height: '100%', justifyContent: 'center' }}>{text}</Tap> : <View style={{ flex: 1 }}>{text}</View>}
      {x.right}
    </Animated.View>
  );
}
