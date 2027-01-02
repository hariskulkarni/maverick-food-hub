import { useState } from 'react';
import { View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useStorefront } from '@/components/storefront/use';
import { useSave } from '@/components/settings/form';
import { Button, Empty, IconButton, Screen, Tap, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { moved } from '@/lib/menu-rules';
import { useRouter } from 'expo-router';
import { space, TOUCH } from '@/lib/theme';
import type { PageCategory } from '@/lib/storefront';

export default function Categories() {
  const load = useStorefront();
  const router = useRouter();
  const [edit, setEdit] = useState<PageCategory[] | null>(null);
  const list = edit ?? load.data?.categories ?? [];
  const dirty = !!edit && !!load.data && JSON.stringify(edit.map((c) => [c.id, c.isActive])) !== JSON.stringify(load.data.categories.map((c) => [c.id, c.isActive]));
  const { busy, save } = useSave(dirty);
  const go = async () => {
    const done = await save(async () => {
      await api('/api/admin/storefront/categories', { method: 'PATCH', json: { items: list.map((c, sortOrder) => ({ id: c.id, sortOrder, isActive: c.isActive })) } });
      await load.reload();
    }, 'The order of the menu is saved', 'stay');
    if (done) setEdit(null);
  };
  return (
    <Screen title="Order of the menu" back load={load} scroll={false} footer={<Button title="Save the order" busy={busy} disabled={!dirty} onPress={() => void go()} />}>
      <FlashList data={list} extraData={dirty} keyExtractor={(c) => c.id} refreshing={load.refreshing} onRefresh={load.refresh} contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }}
        ListHeaderComponent={<Txt v="small" color="muted" style={{ paddingBottom: space.sm }}>Customers see the categories in this order. Tap a category to put its dishes in order.</Txt>}
        ListEmptyComponent={<Empty icon="list-outline" title="There are no categories yet" body="Add them on the menu screen." action={<Button title="Open the menu" onPress={() => router.push('/r/menu')} />} />}
        renderItem={({ item: c, index: i }) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 64 }}>
            <Tap onPress={() => router.push({ pathname: '/r/storefront/items', params: { id: c.id, name: c.name } })} accessibilityLabel={`${i + 1}. ${c.name}, ${c.itemCount} dishes, ${c.isActive ? 'Shown' : 'Hidden'}`} style={{ flex: 1, minHeight: TOUCH, justifyContent: 'center', paddingVertical: space.sm }}>
              <Txt v="strong" color={c.isActive ? 'text' : 'muted'} translate="no">{`${i + 1}. ${c.name}`}</Txt>
              <Txt v="small" color="muted">{`${c.itemCount} dishes, ${c.isActive ? 'shown' : 'hidden'}`}</Txt>
            </Tap>
            <IconButton icon={c.isActive ? 'eye-outline' : 'eye-off-outline'} label={c.isActive ? `Hide ${c.name}` : `Show ${c.name}`} onPress={() => setEdit(list.map((x) => (x.id === c.id ? { ...x, isActive: !x.isActive } : x)))} />
            <View style={{ opacity: i === 0 ? 0.3 : 1 }}><IconButton icon="arrow-up" label={`Move ${c.name} up`} onPress={() => { if (i > 0) setEdit(moved(list, i, i - 1)); }} /></View>
            <View style={{ opacity: i === list.length - 1 ? 0.3 : 1 }}><IconButton icon="arrow-down" label={`Move ${c.name} down`} onPress={() => { if (i < list.length - 1) setEdit(moved(list, i, i + 1)); }} /></View>
          </View>
        )} />
    </Screen>
  );
}
