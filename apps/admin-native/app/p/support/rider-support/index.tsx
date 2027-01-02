import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Card, Chips, Empty, Screen, Txt } from '@/components/ui';
import { ago } from '@/lib/format';
import { label } from '@/lib/support';
import { RIDER_STATUSES, TONE, type RiderStatus } from '@/lib/support-tickets';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Ticket { id: string; subject: string; category: string; status: RiderStatus; messageCount: number; lastActivityAt: string; messages: { fromRider: boolean; body: string }[]; rider: { name: string | null; phone: string | null } }

export default function RiderSupport() {
  const { c } = useTheme();
  const router = useRouter();
  const load = useLoad<{ tickets: Ticket[] }>('/api/platform/rider-support', { everyMs: 30_000, on: 'support' });
  const [status, setStatus] = useState<RiderStatus | 'ALL'>('ALL');
  const all = load.data?.tickets ?? [];
  const rows = status === 'ALL' ? all : all.filter((t) => t.status === status);
  useQuickActions(null);
  return (
    <Screen title="Rider support" back load={load} scroll={false}
      top={<Chips<RiderStatus | 'ALL'> value={status} onChange={setStatus} items={[{ id: 'ALL', label: 'All' }, ...RIDER_STATUSES.map((id) => ({ id, label: label(id), count: all.filter((t) => t.status === id).length || undefined }))]} />}>
      <FlashList data={rows} keyExtractor={(t) => t.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="bicycle-outline" title="No tickets here" body="Riders write to you from their app." />}
        renderItem={({ item: t }) => (
          <Card onPress={() => router.push(`/p/support/rider-support/${t.id}`)} label={t.subject}>
            <Txt v="strong" translate="no">{t.subject}</Txt>
            <Txt v="small" color="muted" translate="no">{t.rider.name ?? t.rider.phone ?? '—'}</Txt>
            {t.messages.at(-1) ? <Txt translate="no" numberOfLines={2}>{t.messages.at(-1)!.body}</Txt> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Badge text={label(t.status)} tone={TONE[t.status]} />
              <Badge text={label(t.category)} />
              <Badge text={`${t.messageCount} messages`} icon="chatbubble-outline" />
            </View>
            <Txt v="small" color="muted">{ago(t.lastActivityAt)}</Txt>
          </Card>
        )} />
    </Screen>
  );
}
