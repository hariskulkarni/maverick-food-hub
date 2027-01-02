import { useState } from 'react';
import { View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { Chips, Empty, Screen } from '@/components/ui';
import { SosCard } from '@/components/riders/sos';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { useSos } from '@/lib/map-data';
import { space } from '@/lib/theme';

const FILTERS = [{ id: 'ACTIVE', label: 'Active' }, { id: 'RESOLVED', label: 'Resolved' }, { id: 'CANCELLED', label: 'Cancelled' }, { id: 'ALL', label: 'All' }] as const;

export default function PlatformSos() {
  const router = useRouter();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('ACTIVE');
  const { load, alerts } = useSos('p', { all: true });
  const rows = alerts.filter((a) => filter === 'ALL' || a.status === filter);
  return (
    <Screen back title="SOS alerts" load={load} scroll={false}
      top={<Chips items={FILTERS.map((f) => ({ ...f, count: alerts.filter((a) => f.id === 'ALL' || a.status === f.id).length }))} value={filter} onChange={setFilter} />}>
      <FlashList data={rows} keyExtractor={(a) => a.id} refreshing={load.refreshing} onRefresh={load.refresh} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} onScroll={onQuickScroll}
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        renderItem={({ item }) => <SosCard alert={item} scope="p" onDone={load.reload} onMap={() => router.navigate(`/p/live?rider=${item.riderId}&t=${Date.now()}` as never)} />}
        ListEmptyComponent={<Empty icon="shield-checkmark-outline" title={filter === 'ACTIVE' ? 'No active alerts' : 'No alerts here'} />} />
    </Screen>
  );
}
