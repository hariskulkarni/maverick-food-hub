import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { PromoCard } from '@/components/offers/parts';
import { usePromotions } from '@/components/offers/use-promotions';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Chips, Empty, Screen, SearchField, StatTile, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { comboMissing, type Combo } from '@/lib/offers';
import { space, useTheme } from '@/lib/theme';

export default function Combos() {
  const { c } = useTheme();
  const router = useRouter();
  const { toast } = useFeedback();
  const load = usePromotions();
  const p = load.data;
  const [active, setActive] = useState<'all' | 'on'>('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const make = () => router.push('/r/offers/combo');
  const noBranch = p?.comboBranchId === null;
  useQuickActions(noBranch ? [] : [{ icon: 'add', label: 'New combo', onPress: make }]);
  const all = p?.combos ?? [];
  const names = new Map(p?.dishes.map((d) => [d.id, d.name]));
  const q = search.trim().toLowerCase();
  const rows = all.filter((x) => (active === 'all' || x.isAvailable) && (!q || [x.name, x.description ?? '', ...x.items.map((i) => names.get(i.menuItemId) ?? '')].join(' ').toLowerCase().includes(q)));

  async function setOn(x: Combo, isAvailable: boolean) {
    const put = (on: boolean) => load.mutate((d) => ({ ...d, combos: d.combos.map((y) => (y.id === x.id ? { ...y, isAvailable: on } : y)) }));
    put(isAvailable);
    setBusy(x.id);
    try { await api(`/api/admin/combos/${x.id}`, { method: 'PATCH', json: { isAvailable } }); await load.reload(); } catch (e) { put(!isAvailable); toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }

  if (p && all.length === 0) {
    return (
      <Screen back title="Combos" load={load}>
        {noBranch ? <Empty icon="storefront-outline" title="No branch yet" body="Add a branch first. Combos belong to a branch." />
          : <Empty icon="layers-outline" title="No combos yet" body="Sell two or more dishes together for one price." action={<Button icon="add" title="New combo" onPress={make} />} />}
      </Screen>
    );
  }
  return (
    <Screen back title="Combos" load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={search} onChangeText={setSearch} placeholder="Combo or dish" /></View>
        <Chips<'all' | 'on'> value={active} onChange={setActive} items={[{ id: 'all', label: 'All', count: all.length }, { id: 'on', label: 'On sale', count: all.filter((x) => x.isAvailable).length }]} />
      </>}>
      <FlashList data={rows} extraData={[busy, p]} keyExtractor={(x) => x.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={all.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingBottom: space.lg }}>
            <StatTile icon="cash-outline" label="Average price" value={money(all.reduce((n, x) => n + x.price, 0) / all.length)} />
            <StatTile icon="restaurant-outline" label="Dishes per combo" value={(all.reduce((n, x) => n + x.items.length, 0) / all.length).toFixed(1)} sub="On average" />
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="search" title="No combo fits" body="Try another word." />}
        renderItem={({ item: x }) => {
          const missing = comboMissing(x, p!.dishes);
          const apart = x.items.reduce((n, i) => n + (p!.dishes.find((d) => d.id === i.menuItemId)?.price ?? 0) * i.quantity, 0);
          return (
            <PromoCard name={x.name} label={money(x.price)} thumb={x.thumb} on={x.isAvailable} busy={busy === x.id} onSwitch={(v) => void setOn(x, v)} onOpen={() => router.push({ pathname: '/r/offers/combo', params: { id: x.id } })}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                <Txt v="strong" color="primary" num>{money(x.price)}</Txt>
                {apart > x.price && <Badge text={`Saves ${money(apart - x.price)}`} tone="success" />}
                <Badge text={x.isAvailable ? 'On sale' : 'Off'} tone={x.isAvailable ? 'success' : 'neutral'} />
              </View>
              <Txt v="small" color="muted" translate="no">{x.items.map((i) => `${i.quantity} × ${names.get(i.menuItemId) ?? ''}`).join(', ')}</Txt>
              {missing.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}><Badge text="Sold out" tone="warning" icon="alert-circle-outline" /><Txt v="small" translate="no">{missing.join(', ')}</Txt></View>}
            </PromoCard>
          );
        }} />
    </Screen>
  );
}
