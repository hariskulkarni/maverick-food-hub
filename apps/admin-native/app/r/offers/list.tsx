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
import { day } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { plural } from '@/lib/menu-rules';
import { expired, OFFER_TYPES, offerReward, offerState, offerType, STATES, type Offer, type OfferType, type Promotions } from '@/lib/offers';
import { space, useTheme } from '@/lib/theme';

const FILTERS = [['all', 'All'], ['active', 'Active'], ['inactive', 'Off'], ['expired', 'Ended']] as const;
type Filter = (typeof FILTERS)[number][0];

export default function OfferList() {
  const { c } = useTheme();
  const router = useRouter();
  const { toast } = useFeedback();
  const load = usePromotions();
  const p = load.data;
  const [filter, setFilter] = useState<Filter>('all');
  const [type, setType] = useState<OfferType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [opened] = useState(() => Date.now());
  const now = Math.max(opened, load.at ?? 0);
  const make = (t?: OfferType) => router.push({ pathname: '/r/offers/offer', params: t ? { type: t } : {} });
  useQuickActions([
    { icon: 'add', label: 'New offer', onPress: () => make() },
    { icon: 'pricetag-outline', label: 'Percentage off', onPress: () => make('PERCENTAGE') },
    { icon: 'sparkles-outline', label: 'First order offer', onPress: () => make('FIRST_ORDER') },
  ]);

  const is: Record<Filter, (o: Offer) => boolean> = { all: () => true, active: (o) => o.isActive && !expired(o, now), inactive: (o) => !o.isActive, expired: (o) => expired(o, now) };
  const all = p?.offers ?? [];
  const q = search.trim().toLowerCase();
  const rows = all.filter((o) => is[filter](o) && (type === 'all' || o.type === type) && (!q || `${o.name} ${o.description ?? ''} ${o.code ?? ''}`.toLowerCase().includes(q)));
  const kinds = OFFER_TYPES.filter((t) => all.some((o) => o.type === t.id));

  async function setOn(o: Offer, isActive: boolean) {
    const put = (on: boolean) => load.mutate((d) => ({ ...d, offers: d.offers.map((x) => (x.id === o.id ? { ...x, isActive: on } : x)) }));
    put(isActive);
    setBusy(o.id);
    try { await api(`/api/admin/offers/${o.id}`, { method: 'PATCH', json: { isActive } }); await load.reload(); } catch (e) { put(!isActive); toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }

  if (p && all.length === 0) {
    return (
      <Screen back title="Offers" load={load}>
        <Empty icon="pricetag-outline" title="No offers yet" body="Give money off, a free dish, or buy some get some. It applies by itself or with a code."
          action={<View style={{ gap: space.sm, alignSelf: 'stretch' }}><Button icon="add" title="New offer" onPress={() => make()} /><Button kind="soft" icon="sparkles-outline" title="Start with a first order offer" onPress={() => make('FIRST_ORDER')} /></View>} />
      </Screen>
    );
  }
  return (
    <Screen back title="Offers" load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={search} onChangeText={setSearch} placeholder="Name, code or description" /></View>
        <Chips<Filter> value={filter} onChange={setFilter} items={FILTERS.map(([id, label]) => ({ id, label, count: all.filter(is[id]).length }))} />
      </>}>
      <FlashList data={rows} extraData={[busy, now]} keyExtractor={(o) => o.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={p ? (
          <View style={{ gap: space.md, paddingBottom: space.lg }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              <StatTile icon="flash-outline" label="Apply by themselves" value={String(all.filter((o) => o.isActive && o.autoApply).length)} sub="No code needed" />
              <StatTile icon="calendar-outline" label="Used this month" value={String(p.offerNumbers.redemptionsThisMonth)} sub="All offers together" />
            </View>
            {p.offerNumbers.topPerformerName && p.offerNumbers.topPerformerUsedCount > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}><Txt v="small" color="muted">Used most:</Txt><Txt v="small" translate="no">{p.offerNumbers.topPerformerName}</Txt><Txt v="small" color="muted">{plural(p.offerNumbers.topPerformerUsedCount, 'time', 'times')}</Txt></View>
            ) : null}
            {kinds.length > 1 && <Pick<OfferType | 'all'> label="Type" value={type} options={[{ id: 'all', label: 'All types' }, ...kinds.map((t) => ({ id: t.id, label: t.label }))]} onChange={setType} />}
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="search" title="No offer fits" body="Try another word, type or state." />}
        renderItem={({ item: o }) => {
          const state = STATES[offerState(o, now)];
          return (
            <PromoCard name={o.name} label={`${state.label}, ${offerReward(o)}`} thumb={o.thumb} on={o.isActive} busy={busy === o.id} onSwitch={(v) => void setOn(o, v)} onOpen={() => router.push({ pathname: '/r/offers/offer', params: { id: o.id } })}>
              <Txt v="strong" color="primary">{offerReward(o)}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Badge text={state.label} tone={state.tone} />
                {o.code ? <Badge text={o.code} icon="ticket-outline" /> : null}
                {o.autoApply && <Badge text="Applies by itself" icon="flash-outline" />}
                {o.stackable && <Badge text="Adds up" icon="add" />}
              </View>
              <Txt v="small" color="muted">{offerType(o.type).label}</Txt>
              <Where offer={o} p={p!} />
              <Txt v="small" color="muted">{o.validTo ? `${day(o.validFrom)} – ${day(o.validTo)}` : `From ${day(o.validFrom)}, no end`}</Txt>
              {o.schedules.length > 0 && <HoursText rows={o.schedules} />}
              <Txt v="small" color="muted" num>{o.usageLimit ? `Used ${o.usedCount} of ${o.usageLimit} times` : `Used ${plural(o.usedCount, 'time', 'times')}`}</Txt>
            </PromoCard>
          );
        }} />
    </Screen>
  );
}

function Where({ offer: o, p }: { offer: Offer; p: Promotions }) {
  const parts = [o.categoryIds.length ? plural(o.categoryIds.length, 'category', 'categories') : '', o.itemIds.length ? plural(o.itemIds.length, 'dish', 'dishes') : ''].filter(Boolean);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
      {p.branches.length > 1 && (o.branchId ? <Txt v="small" color="muted" translate="no">{p.branches.find((b) => b.id === o.branchId)?.name ?? ''}</Txt> : <Txt v="small" color="muted">All branches</Txt>)}
      {(parts.length ? parts : ['Whole menu']).map((t) => <Txt key={t} v="small" color="muted">{t}</Txt>)}
    </View>
  );
}
