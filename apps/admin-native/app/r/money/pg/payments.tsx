import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { usePg } from '@/components/money/pg';
import { useDebounced, useKept } from '@/components/platform/hooks';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Badge, Card, Chips, Empty, Screen, SearchField, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { BUCKETS, PG_STATE, rupees, words, type Bucket } from '@/lib/money';
import { space, useTheme } from '@/lib/theme';

export default function PgPayments() {
  const { c } = useTheme();
  const router = useRouter();
  const [bucket, setBucket] = useState<Bucket | ''>('');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const load = useKept(usePg(q || bucket ? `?q=${encodeURIComponent(q)}&bucket=${bucket}` : ''));
  const counts = load.data?.counts;
  return (
    <Screen title="Flavrly PG payments" back load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Order, UTR or amount (250.00)" /></View>
        <Chips value={bucket} onChange={setBucket} items={[{ id: '', label: 'All' }, ...(Object.keys(BUCKETS) as Bucket[]).map((id) => ({ id, label: BUCKETS[id], count: counts?.[id] }))]} />
      </>}>
      <FlashList data={load.data?.attempts ?? []} keyExtractor={(a) => a.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="card-outline" title="No payments found." />}
        renderItem={({ item: a }) => {
          const [label, tone] = PG_STATE[a.state] ?? [words(a.state), 'neutral' as const];
          return (
            <Card onPress={() => router.push(`/r/orders/${a.orderId}`)} label={`${a.orderCode ?? ''} ${rupees(a.amountPaise)}, ${label}`}>
              <View style={{ flexDirection: 'row', gap: space.sm }}><Txt v="heading" translate="no" style={{ flex: 1 }}>{a.orderCode ?? a.orderId.slice(0, 8)}</Txt><Txt v="heading" num>{rupees(a.amountPaise)}</Txt></View>
              <Badge text={label} tone={tone} />
              {a.reviewReason && <Txt v="small">{a.reviewReason}</Txt>}
              {a.utr && <Txt v="small" color="muted" translate="no" selectable>{`UTR ${a.utr}`}</Txt>}
              <Txt v="small" color="muted">{dayClock(a.createdAt)}</Txt>
            </Card>
          );
        }} />
    </Screen>
  );
}
