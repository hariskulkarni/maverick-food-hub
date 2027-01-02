/** The dishes of the branch: search, categories, and one tap to add. Sizes and add-ons open a panel. */
import { useMemo, useState, type ReactNode } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Chips, Empty, Field, Screen, SearchField, Sheet, Tap, Txt } from '@/components/ui';
import { Note, Tick, VegMark } from '@/components/menu/parts';
import { exact } from '@/lib/orders';
import {
  choicesDone, comboLine, findItems, groupFull, groupHint, itemLine, leastOf, MAX_PER_DISH, needsChoices, priceFrom, startChoices, toggleOption,
  type DraftLine, type MenuItem, type NewLine, type PhoneMenu,
} from '@/lib/phone-order';
import { radius, space, useTheme } from '@/lib/theme';
import type { useLoad } from '@/lib/use-load';
import { Stepper, Totals } from './parts';
import type { QuoteState } from './use';

const COMBOS = 'combos';
interface DishRow { id: string; name: string; price: number; detail: string | null; veg?: boolean; available: boolean; notServed?: string | null; add: () => void }

export function ItemsStep({ title, sub, head, footer, load, lines, onAdd, onQuantity, children }: {
  title: string; sub?: string; /** Steps and messages above the search. */ head: ReactNode; footer: ReactNode;
  load: ReturnType<typeof useLoad<PhoneMenu>>; lines: DraftLine[]; onAdd: (l: NewLine) => void; onQuantity: (key: string, n: number) => void; children?: ReactNode;
}) {
  const { c } = useTheme();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [choosing, setChoosing] = useState<MenuItem | null>(null);
  const menu = load.data;
  const typed = query.trim().toLowerCase();

  const items = useMemo(() => (menu && (typed || category !== COMBOS) ? findItems(menu, query, category || null) : []), [menu, query, typed, category]);
  const combos = useMemo(() => (menu?.combos ?? []).filter((x) => (typed ? typed.split(/\s+/).every((w) => x.name.toLowerCase().includes(w)) : !category || category === COMBOS)), [menu, typed, category]);
  const rows: DishRow[] = [
    ...items.map((i) => ({ id: i.id, name: i.name, veg: i.isVeg, available: i.isAvailable, notServed: i.notServed, price: priceFrom(i), detail: needsChoices(i) ? 'Has sizes or add-ons' : null, add: () => (needsChoices(i) ? setChoosing(i) : onAdd(itemLine(i))) })),
    ...combos.map((x) => ({ id: x.id, name: x.name, available: x.isAvailable !== false, price: x.price, detail: 'Combo', add: () => onAdd(comboLine(x)) })),
  ];

  return (
    <Screen back title={title} sub={sub} load={load} scroll={false} footer={footer}
      top={(
        <>
          {head}
          <View style={{ paddingHorizontal: space.lg }}><SearchField value={query} onChangeText={setQuery} placeholder="Search dishes" /></View>
          {menu && <Chips value={typed ? '-' : category} onChange={(v) => { setCategory(v); setQuery(''); }} items={[{ id: '', label: 'All' }, ...menu.categories.map((x) => ({ id: x.id, label: x.name })), ...(menu.combos.length ? [{ id: COMBOS, label: 'Combos' }] : [])]} />}
        </>
      )}>
      <FlashList data={rows} keyExtractor={(r) => r.id} extraData={lines} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl }}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={menu?.branch.later && items.some((i) => i.notServed) ? <Note tone="info">For a dish that is not served now, go back one step and choose a set time when it is served.</Note> : null}
        ListEmptyComponent={<Empty icon="restaurant-outline" title={typed ? 'No dish matches' : 'No dishes here yet'} body={typed ? 'Check the spelling, or type a part of the name.' : undefined} />}
        renderItem={({ item: r }) => {
          const mine = lines.filter((l) => (l.menuItemId ?? l.comboId) === r.id);
          const count = mine.reduce((n, l) => n + l.quantity, 0);
          // Several versions of a dish are changed in the order itself, where each one is named.
          const own = mine.length === 1 && !mine[0]!.variantId && !mine[0]!.optionIds.length ? mine[0]! : null;
          return (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <Tap onPress={r.add} disabled={!r.available} accessibilityLabel={`${r.name}, ${r.available ? exact(r.price) : r.notServed ?? 'Sold out'}`} accessibilityHint="Adds it to the order"
                style={{ flex: 1, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                {r.veg !== undefined && <VegMark veg={r.veg} />}
                <View style={{ flex: 1 }}>
                  <Txt v="strong" translate="no">{r.name}</Txt>
                  {r.detail ? <Txt v="small" color="muted">{r.detail}</Txt> : null}
                  <Txt v="small" num color={r.available ? 'text' : 'warning'}>{r.available ? exact(r.price) : r.notServed ?? 'Sold out'}</Txt>
                </View>
                {r.available && !own && (count > 0 ? <Badge text={String(count)} tone="primary" icon="checkmark" /> : <Ionicons name="add-circle" size={28} color={c.primary} />)}
              </Tap>
              {own && <Stepper name={r.name} quantity={own.quantity} onChange={(n) => onQuantity(own.key, n)} />}
            </View>
          );
        }} />
      {choosing && <ChoicesSheet key={choosing.id} item={choosing} onClose={() => setChoosing(null)} onAdd={(l) => { onAdd(l); setChoosing(null); }} />}
      {children}
    </Screen>
  );
}

function ChoicesSheet({ item, onClose, onAdd }: { item: MenuItem; onClose: () => void; onAdd: (l: NewLine) => void }) {
  const [x, setX] = useState(() => startChoices(item));
  const line = itemLine(item, x);
  const done = choicesDone(item, x);
  return (
    <Sheet open onClose={onClose} title={item.name}>
      {!!item.variants?.length && (
        <View>
          <Txt v="heading">Size</Txt>
          {item.variants.map((v) => <Tick key={v.id} raw title={`${v.name}  ${exact(v.price)}`} sub={v.isAvailable ? undefined : 'Sold out'} disabled={!v.isAvailable} on={x.sizeId === v.id} onPress={() => setX({ ...x, sizeId: v.id })} />)}
        </View>
      )}
      {item.modifierGroups?.map((g) => (
        <View key={g.id}>
          <Txt v="heading" translate="no">{g.name}</Txt>
          <Txt v="small" color={leastOf(g) > g.options.filter((o) => x.optionIds.includes(o.id)).length ? 'danger' : 'muted'}>{groupHint(g)}</Txt>
          {g.options.map((o) => {
            const on = x.optionIds.includes(o.id);
            return <Tick key={o.id} raw title={o.priceDelta ? `${o.name}  ${o.priceDelta > 0 ? '+' : ''}${exact(o.priceDelta)}` : o.name} sub={o.isAvailable ? undefined : 'Sold out'} disabled={!o.isAvailable || (!on && groupFull(g, x.optionIds))} on={on} onPress={() => setX({ ...x, optionIds: toggleOption(g, o.id, x.optionIds) })} />;
          })}
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt v="heading">How many?</Txt>
        <Stepper name={item.name} quantity={x.quantity} onChange={(n) => setX({ ...x, quantity: Math.min(MAX_PER_DISH, Math.max(1, n)) })} />
      </View>
      {!done && <Txt v="small" color="muted">Choose what is required to go on.</Txt>}
      <Button icon="add" title={`Add for ${exact(line.unitPrice * line.quantity)}`} disabled={!done} onPress={() => onAdd(line)} />
    </Sheet>
  );
}

/** The dishes so far with quantities and notes, and the price of the server. */
export function OrderSheet({ open, onClose, lines, notes, quote, onQuantity, onNote, onNotes }: {
  open: boolean; onClose: () => void; lines: DraftLine[]; /** For the whole order. */ notes: string; quote: QuoteState;
  onQuantity: (key: string, n: number) => void; onNote: (key: string, notes: string) => void; onNotes: (notes: string) => void;
}) {
  const { c } = useTheme();
  const [noting, setNoting] = useState<string | null>(null);
  return (
    <Sheet open={open} onClose={onClose} title="The order">
      {!lines.length && <Txt color="muted">No dishes yet. Tap a dish to add it.</Txt>}
      {lines.map((l) => (
        <View key={l.key} style={{ gap: space.sm, borderRadius: radius.md, backgroundColor: c.sunken, padding: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Txt v="strong" translate="no">{l.name}</Txt>
              {l.options ? <Txt v="small" color="muted" translate="no">{l.options}</Txt> : null}
              <Txt v="small" num>{exact(l.unitPrice * l.quantity)}</Txt>
            </View>
            <Stepper name={l.name} quantity={l.quantity} onChange={(n) => onQuantity(l.key, n)} />
          </View>
          {l.notes || noting === l.key
            ? <Field label="Note for this dish" value={l.notes} maxLength={200} autoFocus={!l.notes} placeholder="Less spicy, no onion" onChangeText={(v) => onNote(l.key, v)} onFocus={() => setNoting(l.key)} onBlur={() => setNoting(null)} />
            : <Button small kind="plain" icon="create-outline" title="Add a note" onPress={() => setNoting(l.key)} style={{ minHeight: 48, alignSelf: 'flex-start' }} />}
        </View>
      ))}
      {lines.length > 0 && <Field label="Note for the whole order" value={notes} maxLength={500} multiline onChangeText={onNotes} />}
      <Totals quote={quote} />
      <Button title="Done" onPress={onClose} />
    </Sheet>
  );
}
