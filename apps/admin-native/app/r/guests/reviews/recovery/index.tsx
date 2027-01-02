import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Stars } from '@/components/guests/parts';
import { RECOVERY, type Recovery, type RecoveryStatus } from '@/components/guests/recovery';
import { Note } from '@/components/menu/parts';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Badge, Card, Chips, Empty, Screen, Txt } from '@/components/ui';
import { ago } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function RecoveryList() {
  const { c } = useTheme();
  const router = useRouter();
  const [status, setStatus] = useState<RecoveryStatus | 'ALL'>('OPEN');
  const load = useLoad<Recovery>(`/api/admin/reviews/recovery${status === 'ALL' ? '' : `?status=${status}`}`, { everyMs: 30_000, on: 'support' });
  return (
    <Screen title="Service recovery" sub="Low ratings to follow up" back load={load} scroll={false}
      top={<Chips<RecoveryStatus | 'ALL'> value={status} onChange={setStatus} items={[...(Object.keys(RECOVERY) as RecoveryStatus[]).map((id) => ({ id, label: RECOVERY[id].text })), { id: 'ALL', label: 'All' }]} />}>
      <FlashList data={load.data?.tickets ?? []} keyExtractor={(x) => x.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={<View style={{ paddingBottom: space.md }}><Note tone="info">A refund, a new dish or a goodwill gesture must come without conditions. Never ask a guest to change, remove or write a review for it.</Note></View>}
        ListEmptyComponent={<Empty icon="heart-outline" title="Nothing to follow up" body="A low rating opens a ticket here." />}
        renderItem={({ item: x }) => (
          <Card onPress={() => router.push(`/r/guests/reviews/recovery/${x.id}`)} label={x.order ? `Order ${x.order.code}, ${x.rating} out of 5 stars` : `QR feedback, ${x.rating} out of 5 stars`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Txt v="heading" style={{ flex: 1 }}>{x.order ? `Order ${x.order.code}` : 'QR feedback'}</Txt>
              <Txt v="small" color="muted">{ago(x.createdAt)}</Txt>
            </View>
            <Stars n={x.rating} />
            {x.comment ? <Txt translate="no" numberOfLines={3}>{x.comment}</Txt> : null}
            <Badge {...RECOVERY[x.status]} />
          </Card>
        )} />
    </Screen>
  );
}
