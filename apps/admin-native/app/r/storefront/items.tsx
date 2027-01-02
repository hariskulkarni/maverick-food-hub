import { useState } from 'react';
import { View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams } from 'expo-router';
import { useSave } from '@/components/settings/form';
import { Button, Empty, IconButton, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { moved } from '@/lib/menu-rules';
import type { PageItem } from '@/lib/storefront';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function Items() {
  const { id = '', name = '' } = useLocalSearchParams<{ id: string; name: string }>();
  const load = useLoad<{ items: PageItem[] }>(id ? `/api/admin/storefront/items?categoryId=${encodeURIComponent(id)}` : null);
  const [edit, setEdit] = useState<PageItem[] | null>(null);
  const list = edit ?? load.data?.items ?? [];
  const key = (l: PageItem[]) => JSON.stringify(l.map((x) => [x.id, x.isFeatured]));
  const dirty = !!edit && !!load.data && key(edit) !== key(load.data.items);
  const { busy, save } = useSave(dirty);
  const go = () => save(() => api('/api/admin/storefront/items', { method: 'PATCH', json: { items: list.map((x, sortOrder) => ({ id: x.id, sortOrder, isFeatured: x.isFeatured })) } }), 'The order of the dishes is saved');
  return (
    <Screen title={name || 'Dishes'} back load={load} scroll={false} footer={<Button title="Save the order" busy={busy} disabled={!dirty} onPress={() => void go()} />}>
      <FlashList data={list} extraData={dirty} keyExtractor={(x) => x.id} refreshing={load.refreshing} onRefresh={load.refresh} contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }}
        ListHeaderComponent={<Txt v="small" color="muted" style={{ paddingBottom: space.sm }}>A star marks a dish as recommended.</Txt>}
        ListEmptyComponent={<Empty icon="fast-food-outline" title="There are no dishes in this category" />}
        renderItem={({ item: x, index: i }) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 60 }}>
            <View style={{ flex: 1 }}>
              <Txt v="strong" color={x.isAvailable ? 'text' : 'muted'} translate="no">{`${i + 1}. ${x.name}`}</Txt>
              {!x.isAvailable && <Txt v="small" color="muted">Sold out</Txt>}
            </View>
            <IconButton icon={x.isFeatured ? 'star' : 'star-outline'} tone={x.isFeatured ? 'warning' : undefined} label={x.isFeatured ? `Take the star off ${x.name}` : `Give ${x.name} a star`} onPress={() => setEdit(list.map((y) => (y.id === x.id ? { ...y, isFeatured: !y.isFeatured } : y)))} />
            <View style={{ opacity: i === 0 ? 0.3 : 1 }}><IconButton icon="arrow-up" label={`Move ${x.name} up`} onPress={() => { if (i > 0) setEdit(moved(list, i, i - 1)); }} /></View>
            <View style={{ opacity: i === list.length - 1 ? 0.3 : 1 }}><IconButton icon="arrow-down" label={`Move ${x.name} down`} onPress={() => { if (i < list.length - 1) setEdit(moved(list, i, i + 1)); }} /></View>
          </View>
        )} />
    </Screen>
  );
}
