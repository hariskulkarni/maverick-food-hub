import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Pick } from '@/components/menu/parts';
import { HoursText, PromoCard } from '@/components/offers/parts';
import { usePromotions } from '@/components/offers/use-promotions';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Chips, Empty, Screen, SearchField, StatTile, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { day, money } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { happyReward, happyState, STATES, type HappyHour, type HappyScope, type Promotions } from '@/lib/offers';
import { space, useTheme } from '@/lib/theme';

const TABS = [['active', 'Active'], ['upcoming', 'Starts later'], ['expired', 'Ended or off'], ['all', 'All']] as const;
type Tab = (typeof TABS)[number][0];
const SCOPES: { id: HappyScope | 'any'; label: string }[] = [{ id: 'any', label: 'Everything' }, { id: 'RESTAURANT', label: 'Whole menu' }, { id: 'CATEGORY', label: 'One category' }, { id: 'MENU_ITEM', label: 'One dish' }, { id: 'COMBO', label: 'One combo' }];

export default function HappyHours() {
  const { c } = useTheme();
  const router = useRouter();
  const { toast } = useFeedback();
  const load = usePromotions();
  const p = load.data;
  const [tab, setTab] = useState<Tab>('active');
  const [scope, setScope] = useState<HappyScope | 'any'>('any');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [opened] = useState(() => Date.now());
  const now = Math.max(opened, load.at ?? 0);
  const make = (preset?: string) => router.push({ pathname: '/r/offers/happy-hour', params: preset ? { preset } : {} });
  useQuickActions([
    { icon: 'add', label: 'New happy hour', onPress: () => make() },
    { icon: 'moon-outline', label: 'Weekday evening', onPress: () => make('0') },
    { icon: 'sunny-outline', label: 'Weekend lunch', onPress: () => make('1') },
  ]);
  const all = p?.happyHours ?? [];
  const q = search.trim().toLowerCase();
  const rows = all.filter((r) => (tab === 'all' || r.lifecycle === tab) && (scope === 'any' || r.scope === scope) && (!q || `${r.name} ${r.description ?? ''}`.toLowerCase().includes(q)));

  async function setOn(r: HappyHour, isActive: boolean) {
    setBusy(r.id);
    // Switching moves the rule to another tab, so the list waits for the server.
    try { await api(`/api/admin/happy-hours/${r.id}`, { method: 'PATCH', json: { isActive } }); await load.reload(); toast(isActive ? 'Switched on' : 'Switched off'); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }

  if (p && all.length === 0) {
    return (
      <Screen back title="Happy hours" load={load}>
        <Empty icon="time-outline" title="No happy hours yet" body="Lower your prices at quiet hours. Customers see the new price on the menu."
          action={<View style={{ gap: space.sm, alignSelf: 'stretch' }}><Button icon="add" title="New happy hour" onPress={() => make()} /><Button kind="soft" icon="moon-outline" title="Start with a weekday evening" onPress={() => make('0')} /></View>} />
      </Screen>
    );
  }
  return (
    <Screen back title="Happy hours" load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={search} onChangeText={setSearch} placeholder="Name or description" /></View>
        <Chips<Tab> value={tab} onChange={setTab} items={TABS.map(([id, label]) => ({ id, label, count: id === 'all' ? all.length : all.filter((r) => r.lifecycle === id).length }))} />
      </>}>
      <FlashList data={rows} extraData={[busy, now]} keyExtractor={(r) => r.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={p ? (
          <View style={{ gap: space.md, paddingBottom: space.lg }}>
            <StatTile icon="cash-outline" label="Customers saved this week" value={money(p.happyHourSavings)} sub="Since Monday" />
            <Pick label="Applies to" value={scope} options={SCOPES} onChange={setScope} />
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="search" title="No happy hour here" body="Try another tab or word." />}
        renderItem={({ item: r }) => {
          const state = STATES[happyState(r, now)];
          return (
            <PromoCard name={r.name} label={`${state.label}, ${happyReward(r)}`} on={r.isActive} busy={busy === r.id} onSwitch={(v) => void setOn(r, v)} onOpen={() => router.push({ pathname: '/r/offers/happy-hour', params: { id: r.id } })}>
              <Txt v="strong" color="primary">{happyReward(r)}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Badge text={state.label} tone={state.tone} />
                {r.minPrice ? <Badge text={`Never below ${money(r.minPrice)}`} /> : null}
              </View>
              <Target rule={r} p={p!} />
              <HoursText rows={r.schedules} />
              <Txt v="small" color="muted">{r.validTo ? `${day(r.validFrom)} – ${day(r.validTo)}` : `From ${day(r.validFrom)}, no end`}</Txt>
            </PromoCard>
          );
        }} />
    </Screen>
  );
}

function Target({ rule: r, p }: { rule: HappyHour; p: Promotions }) {
  const name = r.scope === 'CATEGORY' ? p.categories.find((x) => x.id === r.categoryId)?.name : r.scope === 'MENU_ITEM' ? p.dishes.find((x) => x.id === r.menuItemId)?.name : r.scope === 'COMBO' ? p.comboNames.find((x) => x.id === r.comboId)?.name : undefined;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
      <Txt v="small" color="muted">{SCOPES.find((s) => s.id === r.scope)!.label}</Txt>
      {name ? <Txt v="small" translate="no">{name}</Txt> : null}
    </View>
  );
}
