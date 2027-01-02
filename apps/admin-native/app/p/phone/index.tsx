import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Empty, Row, Screen, SearchField } from '@/components/ui';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { useTaking } from '@/components/phone/use';
import { findPlaces } from '@/lib/phone-order';
import { space, useTheme } from '@/lib/theme';

/** Admin assistants only, as on the website: first the restaurant, then the same screens a restaurant admin has. */
export default function PhoneRestaurants() {
  const { c } = useTheme();
  const router = useRouter();
  const { assistant, load } = useTaking();
  const [query, setQuery] = useState('');
  if (!assistant || !load) return <Screen back title="Phone orders"><Empty icon="lock-closed-outline" title="Only for admin assistants" body="Only a restaurant admin or an admin assistant can take phone orders." /></Screen>;
  const found = findPlaces(load.data?.restaurants ?? [], query);
  return (
    <Screen back title="Phone orders" sub="Which restaurant is the order for?" load={load} scroll={false}
      top={<View style={{ paddingHorizontal: space.lg }}><SearchField value={query} onChangeText={setQuery} placeholder="Name, branch or city" /></View>}>
      <FlashList data={found} keyExtractor={(r) => r.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: QUICK_SPACE }}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="storefront-outline" title="No restaurant found" body="Only approved restaurants with a branch are listed. Check the spelling." />}
        renderItem={({ item: r }) => <Row raw icon="storefront-outline" title={r.name} sub={r.branches.length === 1 ? r.branches[0]!.city : r.branches.map((b) => b.name).join(', ')} onPress={() => router.push({ pathname: '/p/phone/orders', params: { r: r.id } } as never)} />} />
    </Screen>
  );
}
