import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { FlashList } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { useDebounced, useKept } from '@/components/platform/hooks';
import { restaurantLook, type RestaurantState } from '@/components/platform/rules';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Card, Chips, Empty, Screen, SearchField, Txt } from '@/components/ui';
import { API_BASE } from '@/lib/api';
import { day } from '@/lib/format';
import { useSession } from '@/lib/session';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface RestaurantRow extends RestaurantState {
  id: string; name: string; cuisine: string | null; logoUrl: string | null; commissionPct: string; createdAt: string;
  owner: { name: string | null; email: string | null }; _count: { branches: number }; pausedBranches: number; fssaiIssue: string | null; ownerEmailUnconfirmed: boolean;
}
interface List { restaurants: RestaurantRow[]; counts: Record<string, number> }
const STATES = [['', 'All'], ['PENDING', 'Pending'], ['ACTIVE', 'Active'], ['SUSPENDED', 'Suspended'], ['REJECTED', 'Rejected']] as const;

export default function Restaurants() {
  const { c } = useTheme();
  const router = useRouter();
  const { me } = useSession();
  const p = useLocalSearchParams<{ status?: string }>();
  const [state, setState] = useState(p.status ?? '');
  const [text, setText] = useState('');
  const q = useDebounced(text).trim();
  const paused = state === 'PAUSED';
  const load = useKept(useLoad<List>(`/api/app/admin/platform/restaurants?${new URLSearchParams({ status: paused ? '' : state, q })}`, { everyMs: 30_000, on: ['approvals', 'orders'] }));
  const rows = (load.data?.restaurants ?? []).filter((r) => !paused || r.pausedBranches > 0);
  const canOpen = !!me?.can.includes('ops:read');

  const show = (id: string) => { setText(''); setState(id); };
  useQuickActions([
    ...(me?.can.includes('restaurants:write') ? [{ icon: 'add' as const, label: 'New restaurant', onPress: () => router.push('/p/setup/new') }] : []),
    { icon: 'time', label: 'Waiting for approval', onPress: () => show('PENDING') },
    { icon: 'pause-circle', label: 'Closed branches', onPress: () => show('PAUSED') },
    { icon: 'ban', label: 'Suspended restaurants', onPress: () => show('SUSPENDED') },
    ...(canOpen ? [{ icon: 'receipt' as const, label: 'All orders', onPress: () => router.navigate('/p/orders') }] : []),
  ]);

  return (
    <Screen title="Restaurants" back load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Name, web address or cuisine" /></View>
        <Chips<string> value={state} onChange={setState} items={[...STATES.map(([id, label]) => ({ id, label, count: load.data?.counts[id || 'ALL'] })), { id: 'PAUSED', label: 'Closed branches' }]} />
      </>}>
      <FlashList data={rows} keyExtractor={(r) => r.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="storefront-outline" title="No restaurants match" body="Try another name or state." />}
        renderItem={({ item: r }) => {
          const look = restaurantLook(r);
          return (
            <Card onPress={canOpen ? () => router.push(`/p/restaurants/${r.id}`) : undefined} label={`${r.name}, ${look.label}`}>
              <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
                {r.logoUrl ? <Image source={new URL(r.logoUrl, API_BASE).href} contentFit="cover" style={{ width: 48, height: 48, borderRadius: radius.sm }} />
                  : <View style={{ width: 48, height: 48, borderRadius: radius.sm, backgroundColor: c.sunken, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="storefront" size={22} color={c.muted} /></View>}
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt v="heading" translate="no">{r.name}</Txt>
                  {r.cuisine ? <Txt v="small" color="muted" translate="no">{r.cuisine}</Txt> : null}
                </View>
                {canOpen && <Ionicons name="chevron-forward" size={18} color={c.muted} />}
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Badge text={look.label} tone={look.tone} />
                {r.pausedBranches > 0 && <Badge text={`${r.pausedBranches} of ${r._count.branches} branches closed`} tone="warning" icon="pause" />}
              </View>
              {r.fssaiIssue ? <Txt v="small" color={r.status === 'ACTIVE' ? 'danger' : 'warning'}>{r.fssaiIssue}</Txt> : null}
              {r.ownerEmailUnconfirmed && <Txt v="small" color="warning">The email of the owner is not confirmed.</Txt>}
              <Txt v="small" color="muted" translate="no">{r.owner.name ?? r.owner.email ?? '—'}</Txt>
              <Txt v="small" color="muted">{`Commission ${Number(r.commissionPct)}%, joined ${day(r.createdAt)}`}</Txt>
            </Card>
          );
        }} />
    </Screen>
  );
}
