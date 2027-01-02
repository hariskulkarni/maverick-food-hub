/** Choosing dishes and categories for an offer, a coupon, a gift or a combo. */
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { DishPhoto, Ticks, VegMark } from '@/components/menu/parts';
import { Button, Chips, Empty, IconButton, SearchField, Sheet, Tap, Txt } from '@/components/ui';
import { money } from '@/lib/format';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

/** A `Dish` of lib/menu-rules fits. `note`: shown beside the price, for example the branch. */
export interface PickDish { id: string; name: string; price: number; categoryId: string; isAvailable: boolean; isVeg?: boolean; thumb?: string | null; note?: string }
export interface PickCategory { id: string; name: string }

/** The line that opens a picker: what is chosen now, by name. */
function Chosen({ label, names, empty, hint, error, onPress }: { label: string; names: string[]; empty: string; hint?: string; error?: string | null; onPress: () => void }) {
  const { c } = useTheme();
  const text = names.slice(0, 6).join(', ') + (names.length > 6 ? ` +${names.length - 6}` : '');
  return (
    <View style={{ gap: 6 }}>
      <Txt v="small">{label}</Txt>
      <Tap onPress={onPress} accessibilityLabel={`${label}: ${text || empty}`} accessibilityHint="Opens the choices"
        style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: error ? c.danger : c.border, backgroundColor: c.card, paddingHorizontal: space.lg, paddingVertical: space.md }}>
        <Txt style={{ flex: 1 }} color={text ? 'text' : 'muted'} translate={text ? 'no' : undefined}>{text || empty}</Txt>
        <Ionicons name="chevron-forward" size={18} color={c.muted} />
      </Tap>
      {error ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{error}</Txt> : hint ? <Txt v="small" color="muted">{hint}</Txt> : null}
    </View>
  );
}

/**
 * Dishes by search and category. `value` and `onChange` always hold a list; with `single` it has at most one dish and
 * the choice closes the picker. Without `single` nothing changes until the person presses the button.
 */
export function DishPicker({ label, dishes, categories, value, onChange, single, empty = 'Choose dishes', hint, error }: {
  label: string; dishes: PickDish[]; categories: PickCategory[]; value: string[]; onChange: (ids: string[]) => void;
  single?: boolean; /** What stands there while nothing is chosen. */ empty?: string; hint?: string; error?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const names = value.flatMap((id) => dishes.find((d) => d.id === id)?.name ?? []);
  return (
    <>
      <Chosen label={label} names={names} empty={empty} hint={hint} error={error} onPress={() => setOpen(true)} />
      {open && <DishList title={label} dishes={dishes} categories={categories} start={value} single={single} onClose={() => setOpen(false)} onDone={(ids) => { setOpen(false); onChange(ids); }} />}
    </>
  );
}

function DishList({ title, dishes, categories, start, single, onClose, onDone }: { title: string; dishes: PickDish[]; categories: PickCategory[]; start: string[]; single?: boolean; onClose: () => void; onDone: (ids: string[]) => void }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const [picked, setPicked] = useState(start);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const q = search.trim().toLowerCase();
  const shown = dishes.filter((d) => (!category || d.categoryId === category) && (!q || d.name.toLowerCase().includes(q)));
  const press = (id: string) => (single ? onDone([id]) : setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])));
  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg, paddingTop: inset.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingHorizontal: space.xs }}>
          <IconButton icon="close" label="Close" onPress={onClose} />
          <Txt v="title" numberOfLines={1} accessibilityRole="header" style={{ flex: 1 }}>{title}</Txt>
        </View>
        <View style={{ gap: space.sm, paddingBottom: space.sm }}>
          <View style={{ paddingHorizontal: space.lg }}><SearchField value={search} onChangeText={setSearch} placeholder="Search dishes" /></View>
          {categories.length > 1 && <Chips value={category} onChange={setCategory} items={[{ id: '', label: 'All' }, ...categories.map((x) => ({ id: x.id, label: x.name }))]} />}
        </View>
        <FlashList data={shown} extraData={picked} keyExtractor={(d) => d.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl + (single ? inset.bottom : 0) }}
          ListEmptyComponent={<Empty icon="restaurant-outline" title={dishes.length ? 'No dish found' : 'No dishes yet'} body={dishes.length ? 'Try another name or category.' : 'Add dishes to the menu first.'} />}
          renderItem={({ item: d }) => {
            const on = picked.includes(d.id);
            return (
              <Tap feel="select" onPress={() => press(d.id)} accessibilityRole={single ? 'radio' : 'checkbox'} accessibilityState={{ checked: on }} accessibilityLabel={`${d.name}, ${money(d.price)}${d.isAvailable ? '' : ', Sold out'}`}
                style={{ minHeight: TOUCH + 16, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={on ? c.primary : c.muted} />
                <DishPhoto src={d.thumb} size={44} />
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    {d.isVeg !== undefined && <VegMark veg={d.isVeg} size={14} />}
                    <Txt v={on ? 'strong' : 'body'} translate="no" style={{ flex: 1 }}>{d.name}</Txt>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Txt v="small" color="muted" num>{money(d.price)}</Txt>
                    {d.note ? <Txt v="small" color="muted" translate="no">{d.note}</Txt> : null}
                    {!d.isAvailable && <Txt v="small" color="warning">Sold out</Txt>}
                  </View>
                </View>
              </Tap>
            );
          }} />
        {!single && (
          <View style={{ flexDirection: 'row', gap: space.sm, padding: space.lg, paddingBottom: space.lg + inset.bottom, backgroundColor: c.card }}>
            {picked.length > 0 && <Button title="Clear" kind="outline" onPress={() => setPicked([])} />}
            <Button title={picked.length === 0 ? 'Use no dish' : picked.length === 1 ? 'Use 1 dish' : `Use ${picked.length} dishes`} onPress={() => onDone(picked)} style={{ flex: 1 }} />
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function CategoryPicker({ label, categories, value, onChange, empty = 'Choose categories', hint, error }: {
  label: string; categories: PickCategory[]; value: string[]; onChange: (ids: string[]) => void; empty?: string; hint?: string; error?: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Chosen label={label} names={value.flatMap((id) => categories.find((x) => x.id === id)?.name ?? [])} empty={empty} hint={hint} error={error} onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {categories.length ? <Ticks label="Categories" options={categories} value={value} onChange={onChange} /> : <Txt color="muted">No categories yet.</Txt>}
        <Button title="Done" onPress={() => setOpen(false)} />
      </Sheet>
    </>
  );
}
