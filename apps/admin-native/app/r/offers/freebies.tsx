import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { FormSheet, Note } from '@/components/menu/parts';
import { DishPicker } from '@/components/offers/dish-picker';
import { NumberField, PromoCard } from '@/components/offers/parts';
import { useChoices, usePromotions } from '@/components/offers/use-promotions';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Empty, Field, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { amountOf, plural } from '@/lib/menu-rules';
import { changes, type Freebie, type Promotions } from '@/lib/offers';
import { space, TOUCH, useTheme } from '@/lib/theme';

export default function Freebies() {
  const { c } = useTheme();
  const { ask, toast } = useFeedback();
  const params = useLocalSearchParams<{ id?: string; add?: string }>();
  const load = usePromotions();
  const p = load.data;
  const [open, setOpen] = useState<string | null>(params.id ?? (params.add ? 'new' : null));
  const [busy, setBusy] = useState<string | null>(null);
  const noBranch = p?.freebieBranchId === null;
  useQuickActions(noBranch ? [] : [{ icon: 'add', label: 'New free gift', onPress: () => setOpen('new') }]);
  const rows = p?.freebies ?? [];
  const dish = (id: string) => p?.dishes.find((d) => d.id === id);

  async function run(f: Freebie, json: object, done: string) {
    setBusy(f.id);
    try { await api(`/api/admin/freebies/${f.id}`, { method: 'PATCH', json }); await load.reload(); toast(done); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }
  async function remove(f: Freebie) {
    if ((await ask({ title: `Delete the gift ${f.name}?`, body: 'Customers no longer get it. This cannot be undone. To stop it for now, switch it off instead.', yes: 'Delete the gift', no: 'Keep it', danger: true })) === null) return;
    setBusy(f.id);
    try { await api(`/api/admin/freebies/${f.id}`, { method: 'DELETE' }); setOpen(null); await load.reload(); toast('Deleted'); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }
  const edited = rows.find((f) => f.id === open);

  return (
    <Screen back title="Free gifts" load={load} scroll={false}>
      <FlashList data={rows} extraData={[busy, p]} keyExtractor={(f) => f.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={p ? (
          <View style={{ gap: space.md, paddingBottom: space.lg }}>
            {!p.allowFreebies && <Note>Free gifts are switched off for this restaurant, so customers get none. Switch them on in the settings, under order flow.</Note>}
            {p.branches.length > 1 && !noBranch && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}><Txt v="small" color="muted">Gifts work in the branch</Txt><Txt v="small" translate="no">{p.branches.find((b) => b.id === p.freebieBranchId)?.name ?? ''}</Txt></View>}
          </View>
        ) : null}
        ListEmptyComponent={noBranch ? <Empty icon="storefront-outline" title="No branch yet" body="Add a branch first. Gifts belong to a branch." /> : <Empty icon="gift-outline" title="No free gifts yet" body="Give a dish for free when an order is large enough." action={<Button icon="add" title="New free gift" onPress={() => setOpen('new')} />} />}
        renderItem={({ item: f }) => {
          const gone = f.stock <= 0;
          const sold = dish(f.menuItemId)?.isAvailable === false;
          return (
            <PromoCard name={f.name} label={`${f.itemName}, from ${money(f.minOrderAmount)}`} thumb={dish(f.menuItemId)?.thumb} on={f.isActive} busy={busy === f.id} onOpen={() => setOpen(f.id)}
              below={<Button small kind="soft" icon="add" title="Add 10" busy={busy === f.id} onPress={() => void run(f, { stock: f.stock + 10 }, 'Added 10')} style={{ alignSelf: 'flex-start', minHeight: TOUCH }} />}
              onSwitch={(isActive) => void run(f, { isActive }, isActive ? 'Switched on' : 'Switched off')}>
              <Txt translate="no">{f.itemName}</Txt>
              <Txt v="strong" color="primary">{`Orders from ${money(f.minOrderAmount)}`}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Badge text={gone ? 'None left' : `${f.stock} left`} tone={gone ? 'danger' : 'neutral'} />
                <Badge text={`${f.totalGranted} given`} />
                {!f.isActive && <Badge text="Off" />}
                {sold && <Badge text="Dish is sold out" tone="warning" />}
              </View>
            </PromoCard>
          );
        }} />
      {p && !noBranch && (open === 'new' || edited) && <GiftSheet key={open} p={p} gift={edited} onClose={() => setOpen(null)} reload={load.reload} onDelete={edited ? () => void remove(edited) : undefined} />}
    </Screen>
  );
}

function GiftSheet({ p, gift, onClose, reload, onDelete }: { p: Promotions; gift?: Freebie; onClose: () => void; reload: () => Promise<void>; onDelete?: () => void }) {
  const { toast } = useFeedback();
  const { dishes, categories } = useChoices(p, p.freebieBranchId);
  const [start] = useState({ name: gift?.name ?? '', menuItemId: gift?.menuItemId ?? '', minOrderAmount: String(gift?.minOrderAmount ?? 399), stock: String(gift?.stock ?? 50), sortOrder: String(gift?.sortOrder ?? 0), isActive: gift?.isActive ?? true });
  const [d, setD] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof start>) => { setD((x) => ({ ...x, ...patch })); setError(null); };
  const changed = changes(d, start);
  const from = amountOf(d.minOrderAmount);
  const ready = !!d.name.trim() && !!d.menuItemId && from !== null && from <= 1_000_000 && d.stock !== '' && Number(d.stock) <= 1_000_000 && Number(d.sortOrder) <= 9999;
  async function save() {
    setBusy(true);
    const all = { name: d.name.trim(), menuItemId: d.menuItemId, minOrderAmount: from, stock: Number(d.stock), sortOrder: Number(d.sortOrder), isActive: d.isActive };
    try {
      // Only what was changed: gifts are given out meanwhile, and the number left must not jump back.
      if (gift) await api(`/api/admin/freebies/${gift.id}`, { method: 'PATCH', json: Object.fromEntries(Object.entries(all).filter(([k]) => k in changed)) });
      else await api('/api/admin/freebies', { json: all });
      await reload();
      onClose();
      toast('Saved');
    } catch (e) { setError(saidBy(e)); } finally { setBusy(false); }
  }
  return (
    <FormSheet open title={gift ? 'Edit free gift' : 'New free gift'} dirty={Object.keys(changed).length > 0} busy={busy} canSave={ready && (!gift || Object.keys(changed).length > 0)} error={error} onSave={() => void save()} onClose={onClose}>
      <Field label="Name" value={d.name} maxLength={80} onChangeText={(name) => set({ name })} placeholder="Customers see this name" />
      <DishPicker single label="Gift" dishes={dishes} categories={categories} value={d.menuItemId ? [d.menuItemId] : []} empty="Choose a dish" onChange={(v) => set({ menuItemId: v[0] ?? '' })} />
      <NumberField label="Free from an order of (₹)" value={d.minOrderAmount} onChange={(minOrderAmount) => set({ minOrderAmount })} />
      <NumberField whole label="How many are left" value={d.stock} onChange={(stock) => set({ stock })} hint={gift ? plural(gift.totalGranted, 'gift given so far', 'gifts given so far') : 'The gift stops when none is left.'} />
      <NumberField whole label="Place in the list" value={d.sortOrder} onChange={(sortOrder) => set({ sortOrder })} hint="Lower numbers come first." />
      <Toggle title="Gift is on" value={d.isActive} onChange={(isActive) => set({ isActive })} />
      {from !== null && d.menuItemId ? <Note tone="info">{`Customers get it for free from ${money(from)}.`}</Note> : null}
      {onDelete && <Button kind="plain" icon="trash-outline" title="Delete the gift" disabled={busy} onPress={onDelete} />}
    </FormSheet>
  );
}
