import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Photos, Stars } from '@/components/guests/parts';
import { ChoiceSheet } from '@/components/menu/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, IconButton, Screen, StatTile, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { label } from '@/lib/support';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Sum { count: number; avgFood: number | null; avgDelivery: number | null; avgOverall: number | null; lowFoodCount: number; lowDeliveryCount: number; lowOverallCount: number; tagCounts: Record<string, number> }
interface Place extends Sum { restaurantId: string; name: string }
interface Rider extends Sum { riderId: string; name: string; phone: string | null }
interface Recent { id: string; orderId: string; foodRating: number | null; deliveryRating: number | null; overallRating: number | null; comment: string | null; issueTags: string[]; imageUrl: string | null; createdAt: string; order: { id: string; code: string | null; restaurant: string | null; rider: string | null } }
interface Answer { overall: Sum; byRestaurant: Place[]; byRider: Rider[]; recent: Recent[] }
type Tab = 'restaurants' | 'riders' | 'recent';
type Sort = 'low' | 'average' | 'count' | 'name';
type Line = { kind: 'group'; id: string; name: string; phone: string | null; rider: boolean; s: Sum } | { kind: 'one'; id: string; r: Recent };
const SORTS: { id: Sort; label: string }[] = [{ id: 'low', label: 'Most low ratings first' }, { id: 'average', label: 'Worst average first' }, { id: 'count', label: 'Most feedback first' }, { id: 'name', label: 'By name' }];
const one = (n: number | null) => n?.toFixed(1) ?? '—';

function sorted<T extends Sum & { name: string }>(rows: T[], sort: Sort, low: 'lowOverallCount' | 'lowDeliveryCount', average: 'avgOverall' | 'avgDelivery'): T[] {
  return [...rows].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'count' ? b.count - a.count : sort === 'average' ? (a[average] ?? 99) - (b[average] ?? 99) : b[low] - a[low]));
}

export default function PlatformFeedback() {
  const { c } = useTheme();
  const router = useRouter();
  const load = useLoad<Answer>('/api/app/admin/support/feedback', { everyMs: 60_000, on: 'support' });
  const [tab, setTab] = useState<Tab>('restaurants');
  const [sort, setSort] = useState<Sort>('low');
  const [sorting, setSorting] = useState(false);
  const d = load.data;
  const lines: Line[] = !d ? []
    : tab === 'restaurants' ? sorted(d.byRestaurant, sort, 'lowOverallCount', 'avgOverall').map((s) => ({ kind: 'group', id: s.restaurantId, name: s.name, phone: null, rider: false, s }))
    : tab === 'riders' ? sorted(d.byRider, sort, 'lowDeliveryCount', 'avgDelivery').map((s) => ({ kind: 'group', id: s.riderId, name: s.name, phone: s.phone, rider: true, s }))
    : d.recent.map((r) => ({ kind: 'one', id: r.id, r }));
  useQuickActions(tab === 'recent' ? null : [{ icon: 'swap-vertical', label: 'Change the order', onPress: () => setSorting(true) }]);
  return (
    <Screen title="Feedback" sub="Last 30 days, all restaurants" back load={load} scroll={false}
      right={tab === 'recent' ? undefined : <IconButton icon="swap-vertical" label="Change the order" onPress={() => setSorting(true)} />}
      top={<Chips<Tab> value={tab} onChange={setTab} items={[{ id: 'restaurants', label: 'By restaurant' }, { id: 'riders', label: 'By rider' }, { id: 'recent', label: 'Newest' }]} />}>
      <FlashList key={tab} data={lines} keyExtractor={(x) => x.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={d && tab === 'restaurants' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingBottom: space.md }}>
            <StatTile label="Feedback" value={String(d.overall.count)} icon="chatbox-ellipses" />
            <StatTile label="Food" value={one(d.overall.avgFood)} icon="restaurant" tone="warning" />
            <StatTile label="Delivery" value={one(d.overall.avgDelivery)} icon="bicycle" tone="warning" />
            <StatTile label="Overall" value={one(d.overall.avgOverall)} icon="star" tone="warning" />
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="chatbox-ellipses-outline" title="No feedback in the last 30 days" />}
        renderItem={({ item: x }) => x.kind === 'group' ? (
          <Card onPress={x.rider ? () => router.push(`/p/riders/${x.id}`) : () => router.push(`/p/restaurants/${x.id}`)} label={x.name}>
            <Txt v="heading" translate="no">{x.name}</Txt>
            {x.phone ? <Txt v="small" color="muted" translate="no">{x.phone}</Txt> : null}
            {x.rider ? <Txt>{`Delivery ${one(x.s.avgDelivery)}, overall ${one(x.s.avgOverall)}`}</Txt> : <Txt>{`Food ${one(x.s.avgFood)}, delivery ${one(x.s.avgDelivery)}, overall ${one(x.s.avgOverall)}`}</Txt>}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Badge text={`${x.s.count} ratings`} />
              {(x.rider ? x.s.lowDeliveryCount : x.s.lowOverallCount) > 0 && <Badge tone="danger" icon="trending-down" text={`${x.rider ? x.s.lowDeliveryCount : x.s.lowOverallCount} low`} />}
              {x.rider && ['LATE_DELIVERY', 'RIDER_BEHAVIOR'].filter((t) => x.s.tagCounts[t]).map((t) => <Badge key={t} tone="warning" text={`${label(t)}: ${x.s.tagCounts[t]}`} />)}
            </View>
          </Card>
        ) : (
          <Card>
            <Txt v="strong" translate="no">{x.r.order.restaurant ?? '—'}</Txt>
            <Stars label="Food" n={x.r.foodRating} />
            <Stars label="Delivery" n={x.r.deliveryRating} />
            <Stars label="Overall" n={x.r.overallRating} />
            {x.r.comment ? <Txt translate="no" selectable>{x.r.comment}</Txt> : null}
            {x.r.imageUrl && <Photos label="Photo of the guest" items={[{ url: x.r.imageUrl }]} />}
            {x.r.issueTags.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{x.r.issueTags.map((t) => <Badge key={t} text={label(t)} tone="warning" />)}</View>}
            {x.r.order.rider ? <Txt v="small" color="muted">{`Rider: ${x.r.order.rider}`}</Txt> : null}
            <Txt v="small" color="muted">{dayClock(x.r.createdAt)}</Txt>
            <Button kind="plain" icon="receipt-outline" title={`Open order ${x.r.order.code ?? ''}`} onPress={() => router.push(`/p/orders/${x.r.order.id}`)} />
          </Card>
        )} />
      <ChoiceSheet open={sorting} title="Change the order" value={sort} options={SORTS} onClose={() => setSorting(false)} onChange={(x) => { setSorting(false); setSort(x); }} />
    </Screen>
  );
}
