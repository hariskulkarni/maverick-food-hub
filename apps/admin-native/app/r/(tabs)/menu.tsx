import { useCallback, useMemo, useState } from 'react';
import { Switch, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Badge, Button, Chips, Empty, IconButton, Row, Screen, SearchField, Sheet, Tap, Txt, useFeedback } from '@/components/ui';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { BulkBar } from '@/components/menu/bulk-bar';
import { ChoiceSheet, DishPhoto, Note, VegMark } from '@/components/menu/parts';
import { CategoryBadge } from '@/components/menu/category-badge';
import { WrongMarks } from '@/components/menu/wrong-marks';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { saidBy, setPicked, useMenu, usePicked } from '@/lib/menu';
import { dishCount, filterChips, listRows, shownDishes, type Category, type Dish, type Filter, type ListRow } from '@/lib/menu-rules';
import { radius, space, useTheme } from '@/lib/theme';
import { changed } from '@/lib/use-load';

const EDGE = { paddingHorizontal: space.lg };
const TOOLS = [
  { path: '/r/menu/categories', icon: 'reorder-three-outline', title: 'Categories', sub: 'Add, rename, order, hours' },
  { path: '/r/menu/add-many', icon: 'duplicate-outline', title: 'Add many dishes', sub: 'Type or paste a list' },
  { path: '/r/menu/addons', icon: 'options-outline', title: 'Add-ons for many dishes', sub: 'One group for whole categories' },
  { path: '/r/menu/photos', icon: 'images-outline', title: 'Add many photos', sub: 'Matched to dishes by file name' },
  { path: '/r/menu/import', icon: 'cloud-upload-outline', title: 'Upload a menu', sub: 'Excel or CSV, you see every change first' },
  { path: '/r/menu/download', icon: 'download-outline', title: 'Download the menu', sub: 'An Excel file to edit and upload again' },
  { path: '/r/menu/copy', icon: 'copy-outline', title: 'Copy to other outlets', sub: 'Dishes, sizes, add-ons and prices' },
  { path: '/r/menu/history', icon: 'time-outline', title: 'History and undo', sub: 'Your bulk changes of 30 days' },
] as const;

export default function MenuScreen() {
  const router = useRouter();
  const { toast } = useFeedback();
  const { load, menu, setBranch } = useMenu(true);
  const { mutate, reload } = load;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'tools' | 'jump' | null>(null);
  const selection = usePicked();
  const selecting = selection !== null;
  const picked = useMemo(() => selection ?? [], [selection]);
  const chosen = useMemo(() => new Set(picked), [picked]);

  // A category or filter that is gone (another branch, all fixed) must not leave an empty list behind.
  const inCategory = menu?.categories.find((x) => x.id === categoryId) ?? null;
  const view = useMemo(() => ({ search, filter, categoryId: inCategory?.id ?? null }), [search, filter, inCategory?.id]);
  const rows = useMemo(() => (menu ? listRows(menu, view) : []), [menu, view]);
  const chips = useMemo(() => filterChips(menu?.dishes ?? []), [menu]);
  const unpriced = chips.find((x) => x.id === 'noprice')!.count;
  const sticky = useMemo(() => rows.flatMap((r, i) => (r.type === 'category' ? [i] : [])), [rows]);

  const stop = () => setPicked(null);
  const pick = useCallback((id: string) => setPicked(chosen.has(id) ? picked.filter((x) => x !== id) : [...picked, id]), [chosen, picked]);

  const setDish = useCallback(async (d: Dish, isAvailable: boolean) => {
    const put = (on: boolean) => mutate((m) => ({ ...m, dishes: m.dishes.map((x) => (x.id === d.id ? { ...x, isAvailable: on } : x)) }));
    put(isAvailable);
    try { await api(`/api/admin/menu/items/${d.id}`, { method: 'PATCH', json: { isAvailable } }); changed('menu'); } catch (e) { put(!isAvailable); toast(saidBy(e), 'danger'); }
  }, [mutate, toast]);
  const setCategory = useCallback(async (x: Category, isActive: boolean) => {
    const put = (on: boolean) => mutate((m) => ({ ...m, categories: m.categories.map((y) => (y.id === x.id ? { ...y, isActive: on } : y)) }));
    put(isActive);
    try { await api(`/api/admin/menu/categories/${x.id}/toggle`, { json: { isActive } }); await reload(); } catch (e) { put(!isActive); toast(saidBy(e), 'danger'); }
  }, [mutate, reload, toast]);

  const open = useCallback((d: Dish) => router.push({ pathname: '/r/menu/dish', params: { id: d.id } }), [router]);
  const renderItem = useCallback(({ item }: { item: ListRow }) => item.type === 'category'
    // The list takes no side space for the heading it keeps at the top, so each row brings its own.
    ? <View style={EDGE}><CategoryHead row={item} onChange={setCategory} onOpen={(id) => router.push({ pathname: '/r/menu/category', params: { id } })} /></View>
    : <View style={EDGE}><DishRow dish={item.dish} selecting={selecting} on={chosen.has(item.dish.id)} onOpen={open} onPick={pick} onChange={setDish}
        onHold={(d) => { haptic.longPress(); setPicked([d.id]); }} /></View>,
  [setCategory, router, selecting, chosen, open, pick, setDish]);

  const addDish = () => {
    if (menu?.categories.length) { router.push({ pathname: '/r/menu/dish', params: inCategory ? { category: inCategory.id } : {} }); return; }
    toast('Add a category first. Every dish belongs to a category.', 'info');
    router.push('/r/menu/categories');
  };
  const shownIds = menu && selecting ? shownDishes(menu, view).map((d) => d.id) : [];
  const branch = menu?.branches.find((b) => b.id === menu.branchId);

  // None while selecting: the bar with the actions for the selected dishes is open then.
  useQuickActions(!menu?.branchId || selecting ? null : [
    { icon: 'add', label: 'Add a dish', onPress: addDish },
    { icon: 'duplicate-outline', label: 'Add many dishes', onPress: () => router.push('/r/menu/add-many') },
    { icon: 'pricetag-outline', label: 'Change prices', onPress: () => { setPicked([]); toast('Tap the dishes, then press Edit.', 'info'); } },
    ...(menu.novaryq ? [] : [{ icon: 'cloud-upload-outline' as const, label: 'Upload a menu', onPress: () => router.push('/r/menu/import') }]),
    { icon: 'albums-outline', label: 'New category', onPress: () => router.push({ pathname: '/r/menu/categories', params: { add: '1' } }) },
  ]);

  return (
    <Screen
      title={selecting ? `${picked.length} selected` : 'Menu'} sub={!selecting && menu && menu.branches.length === 1 ? dishCount(menu.dishes.length) : undefined} load={load} scroll={false}
      right={selecting ? <IconButton icon="close" label="Stop selecting" onPress={stop} /> : menu?.branchId ? (
        <>
          <IconButton icon="checkbox-outline" label="Select several dishes" onPress={() => setPicked([])} />
          <IconButton icon="construct-outline" label="Menu tools" onPress={() => setSheet('tools')} />
        </>
      ) : undefined}
      top={menu?.branchId ? (
        <>
          {menu.branches.length > 1 && !selecting && <Chips items={menu.branches.map((b) => ({ id: b.id, label: b.name }))} value={menu.branchId} onChange={(id) => { setCategoryId(null); setBranch(id); }} />}
          <View style={{ flexDirection: 'row', paddingHorizontal: space.lg, gap: space.sm, alignItems: 'center' }}>
            <View style={{ flex: 1 }}><SearchField value={search} onChangeText={setSearch} placeholder="Search dishes" /></View>
            <IconButton icon="list" label="Show one category" tone={inCategory ? 'primary' : 'neutral'} onPress={() => setSheet('jump')} />
          </View>
          <Chips items={chips} value={filter} onChange={setFilter} />
          {inCategory && (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.lg }}>
              <Txt v="small" color="muted">Only </Txt><Txt v="strong" translate="no" style={{ flex: 1 }}>{inCategory.name}</Txt>
              <IconButton icon="close-circle" label="Show all categories" onPress={() => setCategoryId(null)} />
            </View>
          )}
        </>
      ) : undefined}
      footer={menu?.branchId && selecting ? <BulkBar menu={menu} picked={picked} shownIds={shownIds} onDone={async () => { stop(); await reload(); }} /> : undefined}
    >
      {menu && !menu.branchId ? <Empty icon="storefront-outline" title="No branch yet" body="A menu belongs to a branch. Add a branch first." /> : menu && (
        <FlashList
          data={rows} renderItem={renderItem} keyExtractor={(r) => r.key} getItemType={(r) => r.type} stickyHeaderIndices={sticky}
          extraData={renderItem} refreshing={load.refreshing} onRefresh={load.refresh} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: QUICK_SPACE }}
          ListHeaderComponent={
            <View style={{ ...EDGE, gap: space.sm }}>
              {menu.novaryq && <Note tone="info">Your menu is managed in Novaryq: names, prices and availability of linked dishes sync here automatically. You can still edit photos, descriptions, sizes and add-ons, and dishes that are only on Flavrly.</Note>}
              {unpriced > 0 && filter !== 'noprice' && (
                <Tap onPress={() => { setSearch(''); setCategoryId(null); setFilter('noprice'); }} accessibilityLabel={`${dishCount(unpriced)} without a price. Show them`}>
                  <Note tone="danger">{`${unpriced === 1 ? '1 dish has no price.' : `${unpriced} dishes have no price.`} Customers cannot see or order a dish without a price.`}</Note>
                </Tap>
              )}
              {!selecting && <WrongMarks menu={menu} onSaved={reload} />}
            </View>
          }
          ListEmptyComponent={menu.dishes.length + menu.categories.length === 0
            ? <Empty icon="restaurant-outline" title="Your menu is empty" body="Add a category, then its dishes. Or upload your menu from a file." action={<Button title="Add a category" onPress={() => router.push('/r/menu/categories')} />} />
            : <Empty icon="search-outline" title="No dish fits" body="Change the search or the filter." action={<Button kind="outline" title="Show all dishes" onPress={() => { setSearch(''); setFilter('all'); setCategoryId(null); }} />} />}
        />
      )}
      <Sheet open={sheet === 'tools'} onClose={() => setSheet(null)} title={branch && menu!.branches.length > 1 ? `Menu of ${branch.name}` : 'Menu tools'}>
        {TOOLS.filter((t) => t.path !== '/r/menu/import' || !menu?.novaryq).map((t) => <Row key={t.path} icon={t.icon} tone="primary" title={t.title} sub={t.sub} onPress={() => { setSheet(null); setPicked(null); router.push(t.path); }} />)}
      </Sheet>
      {menu && (
        <ChoiceSheet open={sheet === 'jump'} title="Show category" value={inCategory?.id ?? 'all'} onClose={() => setSheet(null)} onChange={(id) => { setCategoryId(id === 'all' ? null : id); setSheet(null); }}
          options={[{ id: 'all', label: 'All categories' }, ...menu.categories.map((x) => ({ id: x.id, label: x.name, raw: true, sub: dishCount(menu.dishes.filter((d) => d.categoryId === x.id).length) }))]} />
      )}
    </Screen>
  );
}

function CategoryHead({ row, onChange, onOpen }: { row: Extract<ListRow, { type: 'category' }>; onChange: (x: Category, on: boolean) => void; onOpen: (id: string) => void }) {
  const { c } = useTheme();
  const x = row.category;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: c.bg, paddingTop: space.md, paddingBottom: space.xs, minHeight: 60 }}>
      <Tap onPress={() => onOpen(x.id)} accessibilityLabel={`${x.name}, ${dishCount(row.total)}. Open the category`} style={{ flex: 1, minHeight: 48, justifyContent: 'center' }}>
        <Txt v="heading" translate="no" numberOfLines={2}>{x.name}</Txt>
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
          <Txt v="small" color="muted">{row.shown === row.total ? dishCount(row.total) : `${row.shown} of ${row.total}`}</Txt>
          <CategoryBadge category={x} />
        </View>
      </Tap>
      <Switch value={x.isActive} accessibilityLabel={`${x.name} switched on`} trackColor={{ true: c.primary, false: c.border }} thumbColor="#fff" onValueChange={(v) => { haptic[v ? 'on' : 'off'](); onChange(x, v); }} />
    </View>
  );
}

function DishRow({ dish: d, selecting, on, onOpen, onPick, onHold, onChange }: {
  dish: Dish; selecting: boolean; on: boolean; onOpen: (d: Dish) => void; onPick: (id: string) => void; onHold: (d: Dish) => void; onChange: (d: Dish, on: boolean) => void;
}) {
  const { c } = useTheme();
  const tags = [d.isPopular && 'Popular', d.isRecommended && 'Recommended'].filter((x): x is string => !!x);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primarySoft : c.card }}>
      <Tap onPress={() => (selecting ? onPick(d.id) : onOpen(d))} onLongPress={selecting ? undefined : () => onHold(d)} feel={selecting ? 'select' : 'press'}
        accessibilityRole={selecting ? 'checkbox' : 'button'} accessibilityState={selecting ? { checked: on } : undefined}
        accessibilityLabel={`${d.name}, ${d.isVeg ? 'Veg' : 'Non-veg'}, ${d.priced ? money(d.price) : 'No price'}, ${d.isAvailable ? 'Available' : 'Sold out'}`}
        accessibilityHint={selecting ? undefined : 'Opens the dish. Hold to select several.'}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 96 }}>
        {selecting && <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={on ? c.primary : c.muted} />}
        <View style={{ opacity: d.isAvailable ? 1 : 0.5 }}><DishPhoto src={d.thumb} size={72} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
            <View style={{ paddingTop: 3 }}><VegMark veg={d.isVeg} /></View>
            <Txt v="strong" translate="no" numberOfLines={2} style={{ flex: 1 }}>{d.name}</Txt>
          </View>
          {d.priced ? <Txt v="small" num color="muted">{d.variants.length > 0 ? `${money(Math.min(...d.variants.map((v) => v.price)))} · ${d.variants.length === 1 ? '1 size' : `${d.variants.length} sizes`}` : money(d.price)}</Txt>
            : <Txt v="small" color="danger">No price, hidden from customers</Txt>}
          {(tags.length > 0 || d.locked || !d.isAvailable) && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
              {!d.isAvailable && <Badge text="Sold out" tone="warning" />}
              {d.locked && <Badge text="Novaryq" tone="info" />}
              {tags.map((t) => <Badge key={t} text={t} tone="neutral" />)}
            </View>
          )}
        </View>
      </Tap>
      {!selecting && (
        <Switch value={d.isAvailable} disabled={d.locked} accessibilityLabel={d.locked ? `${d.name} is available, managed in Novaryq` : `${d.name} is available`} trackColor={{ true: c.success, false: c.border }} thumbColor="#fff"
          onValueChange={(v) => { haptic[v ? 'on' : 'off'](); onChange(d, v); }} style={{ minHeight: 48, minWidth: 52 }} />
      )}
    </View>
  );
}
