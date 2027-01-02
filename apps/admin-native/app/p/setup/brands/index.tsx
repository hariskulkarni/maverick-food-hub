import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { Note } from '@/components/menu/parts';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { brandLook, type Brand } from '@/components/setup/brand';
import { Badge, Button, Card, Chips, Empty, Screen, SearchField, Txt } from '@/components/ui';
import { money } from '@/lib/format';
import { picture } from '@/lib/menu';
import { useSession } from '@/lib/session';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function Brands() {
  const router = useRouter();
  const { c } = useTheme();
  const { me } = useSession();
  const allowed = !!me?.can.includes('platform:admin');
  const load = useLoad<{ brands: Brand[] }>(allowed ? '/api/platform/brands' : null);
  const [q, setQ] = useState('');
  const [state, setState] = useState('ALL');
  if (!allowed) return <Screen title="Brands" back><Note>Only a super admin can see this.</Note></Screen>;
  const all = load.data?.brands ?? [];
  const find = q.trim().toLowerCase();
  const rows = all.filter((b) => (state === 'ALL' || b.status === state) && (!find || b.name.toLowerCase().includes(find) || b.slug.includes(find)));
  const count = (s: string) => all.filter((b) => b.status === s).length;
  return (
    <Screen title="Brands" back load={load} scroll={false} footer={<Button icon="add" title="Add a brand" onPress={() => router.push('/p/setup/brands/new')} />}
      top={(
        <View style={{ gap: space.sm }}>
          <View style={{ paddingHorizontal: space.lg }}><SearchField value={q} onChangeText={setQ} placeholder="Name or web address" /></View>
          <Chips value={state} onChange={setState} items={[{ id: 'ALL', label: 'All', count: all.length }, { id: 'ACTIVE', label: 'Active', count: count('ACTIVE') }, { id: 'PENDING', label: 'Waiting', count: count('PENDING') }, { id: 'SUSPENDED', label: 'Switched off', count: count('SUSPENDED') }]} />
        </View>
      )}>
      <FlashList data={rows} keyExtractor={(b) => b.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="ribbon-outline" title={all.length ? 'No brands match' : 'No brands yet'} body={all.length ? undefined : 'A brand puts several restaurants of one owner on one page and in one report.'} />}
        renderItem={({ item: b }) => (
          <Card onPress={() => router.push(`/p/setup/brands/${b.id}`)} label={`${b.name}, ${brandLook(b.status).label}`}>
            <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
              {b.logoUrl ? <Image source={picture(b.logoUrl)} contentFit="cover" style={{ width: 48, height: 48, borderRadius: radius.sm }} />
                : <View style={{ width: 48, height: 48, borderRadius: radius.sm, backgroundColor: c.sunken, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="ribbon" size={22} color={c.muted} /></View>}
              <View style={{ flex: 1, gap: 2 }}><Txt v="heading" translate="no">{b.name}</Txt>{b.tagline ? <Txt v="small" color="muted" translate="no">{b.tagline}</Txt> : null}</View>
            </View>
            <Badge text={brandLook(b.status).label} tone={brandLook(b.status).tone} />
            <Txt v="small" color="muted" num>{`${b.cuisineCount ?? 0} restaurants, ${b.lifetimeOrders ?? 0} orders, ${money(b.lifetimeRevenue ?? 0)}`}</Txt>
          </Card>
        )} />
    </Screen>
  );
}
