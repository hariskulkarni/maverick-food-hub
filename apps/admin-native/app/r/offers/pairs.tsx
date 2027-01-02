import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { DishPhoto, FormSheet, Pick, Ticks } from '@/components/menu/parts';
import { DishPicker } from '@/components/offers/dish-picker';
import { NumberField } from '@/components/offers/parts';
import { useChoices, usePromotions } from '@/components/offers/use-promotions';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Empty, Screen, SearchField, Tap, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { KINDS, pairGroups, type Kind, type Promotions } from '@/lib/offers';
import { space, TOUCH, useTheme } from '@/lib/theme';

const places = (s: string) => [...(s.includes('pdp') ? ['On the dish page'] : []), ...(s.includes('cart') ? ['In the cart'] : [])];
type PairRow = ReturnType<typeof pairGroups>[number]['rows'][number];

/** What the customer app suggests beside a dish and in the cart. */
export default function Pairs() {
  const { c } = useTheme();
  const load = usePromotions();
  const p = load.data;
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [open, setOpen] = useState<PairRow | null>(null);
  useQuickActions([{ icon: 'add', label: 'New suggestion', onPress: () => setAdding('') }]);
  const groups = p ? pairGroups(p.crossSells, p.dishes, search) : [];
  return (
    <Screen back title="Goes well with" load={load} scroll={false} top={p?.crossSells.length ? <View style={{ paddingHorizontal: space.lg }}><SearchField value={search} onChangeText={setSearch} placeholder="Search dishes" /></View> : undefined}>
      <FlashList data={groups} keyExtractor={(g) => g.parent.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={p?.crossSells.length ? <Empty icon="search" title="No dish found" body="Try another name." />
          : <Empty icon="git-merge-outline" title="No suggestions yet" body="Suggest a drink, a side or a dessert beside a dish. Customers add it with one tap." action={<Button icon="add" title="New suggestion" onPress={() => setAdding('')} />} />}
        renderItem={({ item: g }) => (
          <Card style={{ gap: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <DishPhoto src={g.parent.thumb} size={44} />
              <Txt v="heading" translate="no" style={{ flex: 1 }}>{g.parent.name}</Txt>
            </View>
            {g.rows.map((r, i) => (
              <View key={r.id} style={{ gap: 4 }}>
                {g.rows[i - 1]?.kind !== r.kind && <Txt v="small" color="muted">{KINDS.find((k) => k.id === r.kind)?.label ?? 'Other'}</Txt>}
                <Tap onPress={() => setOpen(r)} accessibilityHint="Opens place and delete" accessibilityLabel={r.dish?.name} style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs }}>
                  <DishPhoto src={r.dish?.thumb} size={36} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Txt translate="no">{r.dish?.name ?? ''}</Txt>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      <Txt v="small" color="muted" num>{money(r.dish?.price)}</Txt>
                      {places(r.surface).map((t) => <Badge key={t} text={t} />)}
                      {r.dish?.isAvailable === false && <Badge text="Sold out" tone="warning" />}
                      {!r.isActive && <Badge text="Off" />}
                      {r.source !== 'manual' && <Badge text="Made automatically" tone="info" />}
                    </View>
                  </View>
                </Tap>
              </View>
            ))}
            <Button small kind="plain" icon="add" title="Add a dish here" onPress={() => setAdding(g.parent.id)} style={{ minHeight: TOUCH }} />
          </Card>
        )} />
      {p && adding !== null && <AddPair key={adding} p={p} parent={adding} onClose={() => setAdding(null)} reload={load.reload} />}
      {open && <EditPair key={open.id} row={open} onClose={() => setOpen(null)} reload={load.reload} />}
    </Screen>
  );
}

function AddPair({ p, parent: first, onClose, reload }: { p: Promotions; parent: string; onClose: () => void; reload: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [parent, setParent] = useState(first);
  const [dish, setDish] = useState('');
  const [kind, setKind] = useState<Kind>('frequently_together');
  const [where, setWhere] = useState(['pdp', 'cart']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const all = useChoices(p);
  // Both dishes must be of one branch, or the customer could not order them together.
  const beside = useChoices(p, p.dishes.find((d) => d.id === parent)?.branchId);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api('/api/admin/cross-sell', { json: { parentItemId: parent, suggestedItemId: dish, surface: ['pdp', 'cart'].filter((x) => where.includes(x)).join(','), sortOrder: 0, kind } });
      await reload();
      onClose();
      toast('Added');
    } catch (e) { setError(saidBy(e)); } finally { setBusy(false); }
  }
  return (
    <FormSheet open title="New suggestion" dirty={!!dish} busy={busy} save="Add" canSave={!!parent && !!dish && where.length > 0} error={error} onSave={() => void save()} onClose={onClose}>
      <DishPicker single label="When a customer chooses" dishes={all.dishes} categories={all.categories} value={parent ? [parent] : []} empty="Choose a dish" onChange={(v) => { setParent(v[0] ?? ''); setDish(''); }} />
      {parent ? <DishPicker single label="Suggest this dish" dishes={beside.dishes.filter((d) => d.id !== parent)} categories={beside.categories} value={dish ? [dish] : []} empty="Choose a dish" onChange={(v) => setDish(v[0] ?? '')} /> : null}
      <Pick<Kind> label="Title above it" value={kind} options={KINDS} onChange={setKind} />
      <Ticks label="Where it shows" options={[{ id: 'pdp', name: 'On the dish page' }, { id: 'cart', name: 'In the cart' }]} value={where} onChange={setWhere} />
    </FormSheet>
  );
}

function EditPair({ row, onClose, reload }: { row: PairRow; onClose: () => void; reload: () => Promise<void> }) {
  const { ask, toast } = useFeedback();
  const [place, setPlace] = useState(String(row.sortOrder));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(method: 'PATCH' | 'DELETE', done: string, json?: object) {
    setBusy(true);
    try { await api(`/api/admin/cross-sell/${row.id}`, { method, json }); await reload(); onClose(); toast(done); } catch (e) { setError(saidBy(e)); } finally { setBusy(false); }
  }
  async function remove() {
    if ((await ask({ title: `Stop suggesting ${row.dish?.name ?? ''}?`, body: 'The dish stays on the menu. Only the suggestion goes.', yes: 'Delete the suggestion', no: 'Keep it', danger: true })) !== null) await run('DELETE', 'Deleted');
  }
  return (
    <FormSheet open title="Suggestion" dirty={place !== String(row.sortOrder)} busy={busy} canSave={place !== '' && place !== String(row.sortOrder)} error={error} onSave={() => void run('PATCH', 'Saved', { sortOrder: Number(place) })} onClose={onClose}>
      <Txt v="strong" translate="no">{row.dish?.name ?? ''}</Txt>
      <NumberField whole label="Place in the list" value={place} onChange={setPlace} hint="Lower numbers come first." />
      <Button kind="plain" icon="trash-outline" title="Delete the suggestion" disabled={busy} onPress={() => void remove()} />
    </FormSheet>
  );
}
