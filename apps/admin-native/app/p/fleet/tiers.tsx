import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Badges } from '@/components/fleet/parts';
import { ChoiceSheet } from '@/components/menu/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Card, Chips, Empty, Screen, Txt } from '@/components/ui';
import { sortTiers, TIERS, words, type Tier, type TierRow, type TierSort } from '@/lib/fleet';
import { money } from '@/lib/format';
import { space, useTheme, type Tone } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const TONE: Record<Tier, Tone> = { PLATINUM: 'primary', GOLD: 'warning', SILVER: 'info', BRONZE: 'neutral' };
const SORTS: { id: TierSort; label: string }[] = [{ id: 'tier', label: 'Highest tier' }, { id: 'name', label: 'Name' }, { id: 'deliveries', label: 'Most deliveries' }, { id: 'rating', label: 'Best rating' }, { id: 'earnings', label: 'Highest earnings' }];

export default function Tiers() {
  const { c } = useTheme();
  const router = useRouter();
  const load = useLoad<{ riders: TierRow[]; distribution: Record<Tier, number> }>('/api/platform/rider-tiers', { everyMs: 60_000 });
  const [tier, setTier] = useState<Tier | 'ALL'>('ALL');
  const [sort, setSort] = useState<TierSort>('tier');
  const [sorting, setSorting] = useState(false);
  const all = load.data?.riders ?? [];
  const rows = sortTiers(tier === 'ALL' ? all : all.filter((r) => r.tier === tier), sort);
  useQuickActions([{ icon: 'swap-vertical', label: 'Sort the list', onPress: () => setSorting(true) }]);

  return (
    <Screen back title="Rider tiers" load={load} scroll={false}
      top={<Chips<Tier | 'ALL'> value={tier} onChange={setTier} items={[{ id: 'ALL', label: 'All', count: all.length }, ...TIERS.map((x) => ({ id: x, label: words(x), count: load.data?.distribution[x] ?? 0 }))]} />}>
      <FlashList data={rows} keyExtractor={(r) => r.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={
          <View style={{ paddingBottom: space.md, gap: 2 }}>
            <Txt v="small" color="muted">A tier comes from all deliveries so far and the rating.</Txt>
            <Txt v="small" color="muted">Silver: 50 deliveries and 4.0. Gold: 200 and 4.3. Platinum: 500 and 4.6.</Txt>
          </View>}
        ListEmptyComponent={<Empty icon="ribbon-outline" title="No riders here" />}
        renderItem={({ item: r }) => (
          <Card onPress={() => router.push(`/p/riders/${r.id}` as never)} label={`${r.name ?? r.phone ?? 'Rider'}, ${words(r.tier)}`}>
            <Txt v="heading" translate="no">{r.name ?? r.phone ?? 'Rider'}</Txt>
            {r.name && r.phone ? <Txt v="small" color="muted" num translate="no">{r.phone}</Txt> : null}
            <Badges>
              <Badge text={words(r.tier)} tone={TONE[r.tier]} icon="ribbon" />
              <Badge text={r.riderType === 'DEDICATED' ? 'Rider of one restaurant' : 'Flavrly rider'} />
            </Badges>
            <Txt v="small" color="muted">{`${r.totalDeliveries} deliveries, earned ${money(r.totalEarnings)}`}</Txt>
            <Txt v="small" color="muted">{r.rating === null ? 'No rating yet' : `Rating ${r.rating.toFixed(1)}`}</Txt>
          </Card>
        )} />
      <ChoiceSheet open={sorting} title="Sort the list" value={sort} options={SORTS} onClose={() => setSorting(false)} onChange={(v) => { setSort(v); setSorting(false); }} />
    </Screen>
  );
}
