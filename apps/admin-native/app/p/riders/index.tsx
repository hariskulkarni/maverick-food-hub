import { useState } from 'react';
import { View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { Badge, Button, Chips, Empty, Row, Screen, SearchField } from '@/components/ui';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { DIRECTORY, useSos, type Directory } from '@/lib/map-data';
import { findRiders, inDirectory, RIDER_FILTERS, type DirectoryFilter, type DirectoryRider } from '@/lib/map-riders';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

function Status({ r }: { r: DirectoryRider }) {
  if (r.user.deletedAt) return <Badge text="Deleted" />;
  if (r.user.suspendedAt) return <Badge tone="danger" icon="pause" text="Paused" />;
  if (!r.approvedAt) return <Badge tone="warning" icon="hourglass" text="Not approved" />;
  return <Badge tone={r.isOnline ? 'success' : 'neutral'} icon={r.isOnline ? 'radio-button-on' : 'moon'} text={r.isOnline ? 'On duty' : 'Off duty'} />;
}

export default function PlatformRiders() {
  const router = useRouter();
  const load = useLoad<Directory>(DIRECTORY, { everyMs: 30_000, on: ['riders', 'approvals'] });
  const { active } = useSos('p');
  const [filter, setFilter] = useState<DirectoryFilter>('ACTIVE');
  const [q, setQ] = useState('');
  const all = load.data?.riders ?? [];
  const waiting = load.data?.applications.length ?? 0;
  useQuickActions([
    { icon: 'shield', label: 'SOS alerts', onPress: () => router.push('/p/riders/sos' as never) },
    { icon: 'person-add', label: 'People who want to ride', onPress: () => router.push('/p/riders/applications' as never) },
  ]);
  const rows = findRiders(all, filter, q);
  return (
    <Screen back title="Riders" load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={q} onChangeText={setQ} placeholder="Search name, phone or plate" /></View>
        <Chips items={RIDER_FILTERS.map((f) => ({ ...f, count: all.filter((r) => inDirectory(r, f.id)).length }))} value={filter} onChange={setFilter} />
      </>}>
      <FlashList data={rows} keyExtractor={(r) => r.id} refreshing={load.refreshing} onRefresh={load.refresh} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: QUICK_SPACE }} onScroll={onQuickScroll}
        ListHeaderComponent={
          <View style={{ gap: space.sm, paddingBottom: space.sm }}>
            {active.length > 0 && <Button kind="danger" icon="warning" title={active.length === 1 ? '1 rider needs help now' : `${active.length} riders need help now`} onPress={() => router.push('/p/riders/sos' as never)} />}
            {waiting > 0 && <Button kind="soft" icon="person-add" title={waiting === 1 ? '1 person wants to ride' : `${waiting} people want to ride`} onPress={() => router.push('/p/riders/applications' as never)} />}
          </View>
        }
        renderItem={({ item: r }) => (
          <Row raw icon="bicycle" tone={r.isOnline && !r.user.suspendedAt ? 'success' : 'neutral'} title={`${r.user.isTestAccount ? 'TEST · ' : ''}${r.user.name ?? 'Rider'}`} sub={[r.user.phone, r.vehicleNumber].filter(Boolean).join(' · ')}
            right={<View style={{ alignItems: 'flex-end', gap: 4 }}><Status r={r} />{r.training.missing > 0 && <Badge tone="warning" icon="school" text={`Training: ${r.training.missing}`} />}</View>} onPress={() => router.push(`/p/riders/${r.id}` as never)} />
        )}
        ListEmptyComponent={<Empty icon="search" title="Nobody here" body="Choose another filter or clear the search." />} />
    </Screen>
  );
}
