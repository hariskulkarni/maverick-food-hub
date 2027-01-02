import { useCallback, useLayoutEffect, useState } from 'react';
import { Switch, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Button, Empty, Screen, Tap, Txt, useFeedback } from '@/components/ui';
import { CategoryBadge } from '@/components/menu/category-badge';
import { ChoiceSheet, NameSheet } from '@/components/menu/parts';
import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { saidBy, useMenu } from '@/lib/menu';
import { dishCount, moved, type Category } from '@/lib/menu-rules';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

interface Drag { from: SharedValue<number>; to: SharedValue<number>; y: SharedValue<number> }

export default function Categories() {
  const router = useRouter();
  const { toast } = useFeedback();
  const { load, menu } = useMenu();
  const { mutate, reload } = load;
  const [adding, setAdding] = useState(useLocalSearchParams<{ add?: string }>().add === '1');
  const [moving, setMoving] = useState<Category | null>(null);
  const [saving, setSaving] = useState(false);
  const height = 72 * Math.min(1.6, Math.max(1, useWindowDimensions().fontScale));
  const list = menu?.categories ?? [];
  const from = useSharedValue(-1);
  const to = useSharedValue(-1);
  const y = useSharedValue(0);
  const order = list.map((x) => x.id).join();
  // The rows are in their new places now: drop the shifts of the drag in the same frame.
  useLayoutEffect(() => { from.set(-1); to.set(-1); y.set(0); }, [order, from, to, y]);

  const counts = new Map<string, number>();
  for (const d of menu?.dishes ?? []) counts.set(d.categoryId, (counts.get(d.categoryId) ?? 0) + 1);

  async function move(a: number, b: number) {
    if (a === b || b < 0 || b >= list.length) { from.set(-1); return; }
    const next = moved(list, a, b);
    mutate((m) => ({ ...m, categories: next }));
    setSaving(true);
    try {
      await api('/api/admin/storefront/categories', { method: 'PATCH', json: { items: next.map((x, i) => ({ id: x.id, sortOrder: i })) } });
      toast(`${next[b]!.name} is now number ${b + 1} of ${next.length}`);
    } catch (e) { mutate((m) => ({ ...m, categories: list })); toast(saidBy(e), 'danger'); } finally { setSaving(false); await reload(); }
  }
  const setOn = useCallback(async (x: Category, isActive: boolean) => {
    const put = (on: boolean) => mutate((m) => ({ ...m, categories: m.categories.map((v) => (v.id === x.id ? { ...v, isActive: on } : v)) }));
    put(isActive);
    try { await api(`/api/admin/menu/categories/${x.id}/toggle`, { json: { isActive } }); await reload(); } catch (e) { put(!isActive); toast(saidBy(e), 'danger'); }
  }, [mutate, reload, toast]);
  const add = async (name: string) => {
    try {
      await api('/api/admin/menu/categories', { json: { branchId: menu!.branchId, name, sortOrder: Math.max(0, ...list.map((x) => x.sortOrder)) + 1 } });
      toast('Category added');
      await reload();
      return null;
    } catch (e) { return saidBy(e); }
  };

  return (
    <Screen title="Categories" back load={load} footer={menu?.branchId ? <Button icon="add" title="Add a category" onPress={() => setAdding(true)} /> : undefined}>
      {list.length === 0 ? <Empty icon="albums-outline" title="No categories yet" body="Every dish belongs to a category, for example Starters." /> : (
        <>
          <Txt color="muted">Customers see categories in this order. Hold the handle and drag, or tap it to choose a place.</Txt>
          <View>
            {list.map((x, i) => (
              <CategoryRow key={x.id} category={x} index={i} total={list.length} height={height} dishes={counts.get(x.id) ?? 0} drag={{ from, to, y }} disabled={saving}
                onDrop={(a, b) => void move(a, b)} onMove={() => setMoving(x)} onSwitch={setOn} onOpen={() => router.push({ pathname: '/r/menu/category', params: { id: x.id } })} />
            ))}
          </View>
        </>
      )}
      <NameSheet open={adding} title="New category" label="Name" save="Add the category" run={add} onClose={() => setAdding(false)} />
      <ChoiceSheet open={!!moving} title={moving ? `Move ${moving.name} to place` : ''} value={moving ? String(list.findIndex((x) => x.id === moving.id)) : null}
        options={list.map((x, i) => ({ id: String(i), label: String(i + 1), sub: x.name }))} onClose={() => setMoving(null)}
        onChange={(v) => { const a = list.findIndex((x) => x.id === moving?.id); setMoving(null); if (a >= 0) void move(a, Number(v)); }} />
    </Screen>
  );
}

function CategoryRow({ category: x, index, total, height, dishes, drag, disabled, onDrop, onMove, onSwitch, onOpen }: {
  category: Category; index: number; total: number; height: number; dishes: number; drag: Drag; disabled: boolean;
  onDrop: (from: number, to: number) => void; onMove: () => void; onSwitch: (x: Category, on: boolean) => void; onOpen: () => void;
}) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const { from, to, y } = drag;
  const lift = haptic.longPress;
  const tick = haptic.select;
  // shortcut: the list does not scroll while dragging; tapping the handle moves a category any distance.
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
    // Without a drag the rows are where they belong: no movement back.
    return { transform: [{ translateY: a < 0 || still ? shift : withTiming(shift, { duration: 140 }) }], zIndex: 0, elevation: 0 };
  });
  return (
    <Animated.View style={[{ height, flexDirection: 'row', alignItems: 'center', gap: space.xs, backgroundColor: c.card, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, paddingRight: space.md }, style]}>
      <GestureDetector gesture={pan}>
        <Tap onPress={onMove} disabled={disabled} accessibilityLabel={`Move ${x.name}, number ${index + 1} of ${total}`} style={{ width: TOUCH, height: '100%', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="reorder-three" size={26} color={c.muted} />
        </Tap>
      </GestureDetector>
      <Tap onPress={onOpen} accessibilityLabel={`${x.name}, ${dishCount(dishes)}. Open the category`} style={{ flex: 1, height: '100%', justifyContent: 'center' }}>
        <Txt v="strong" translate="no" numberOfLines={1}>{x.name}</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><Txt v="small" color="muted">{dishCount(dishes)}</Txt><CategoryBadge category={x} /></View>
      </Tap>
      <Switch value={x.isActive} accessibilityLabel={`${x.name} switched on`} trackColor={{ true: c.primary, false: c.border }} thumbColor="#fff" onValueChange={(v) => { haptic[v ? 'on' : 'off'](); onSwitch(x, v); }} />
    </Animated.View>
  );
}
