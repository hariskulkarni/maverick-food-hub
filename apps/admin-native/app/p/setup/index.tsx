import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { useDebounced } from '@/components/platform/hooks';
import { restaurantLook, type RestaurantState } from '@/components/platform/rules';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Badge, Button, Card, Empty, Row, Screen, SearchField, Txt } from '@/components/ui';
import { useSession } from '@/lib/session';
import { readDraft } from '@/lib/setup';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Item extends RestaurantState { id: string; name: string; slug: string }

/** Everything that sets up restaurants; the daily work on one is in app/p/restaurants. */
export default function Setup() {
  const router = useRouter();
  const { c } = useTheme();
  const { me } = useSession();
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const load = useLoad<{ restaurants: Item[] }>(`/api/app/admin/platform/restaurants${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const write = !!me?.can.includes('restaurants:write');
  const rows = load.data?.restaurants ?? [];
  const typed = write && me ? readDraft(me.id) : null;
  return (
    <Screen title="Set up restaurants" back load={load} scroll={false} top={<View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Name or web address" /></View>}
      footer={write ? <Button icon="add" title={typed ? 'Go on with the new restaurant' : 'Add a restaurant'} onPress={() => router.push('/p/setup/new')} /> : undefined}>
      <FlashList data={rows} keyExtractor={(r) => r.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={q || !write ? null : (
          <View style={{ gap: space.md, marginBottom: space.lg }}>
            <Card>
              <Row icon="swap-vertical" title="Order of restaurants" sub="What customers see first" onPress={() => router.push('/p/setup/order')} />
              <Row icon="git-network" title="Groups" sub="Main restaurants and their outlets" onPress={() => router.push('/p/setup/groups')} />
              <Row icon="ribbon" title="Brands" sub="Several restaurants on one page" onPress={() => router.push('/p/setup/brands')} />
            </Card>
            <Txt v="heading" accessibilityRole="header">Change a restaurant</Txt>
          </View>
        )}
        ListEmptyComponent={<Empty icon="storefront-outline" title={q ? 'No restaurants match' : 'No restaurants yet'} />}
        renderItem={({ item: r }) => (
          <Card onPress={() => router.push(`/p/setup/restaurant/${r.id}`)} label={`${r.name}, ${restaurantLook(r).label}`}>
            <Txt v="strong" translate="no">{r.name}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}><Badge text={restaurantLook(r).label} tone={restaurantLook(r).tone} /><Txt v="small" color="muted" translate="no">{`/r/${r.slug}`}</Txt></View>
          </Card>
        )} />
    </Screen>
  );
}
