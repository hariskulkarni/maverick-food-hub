import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { RefreshControl, View, type TextInput } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Chips, Empty, IconButton, Row, Screen, SearchField, Sheet, Txt } from '@/components/ui';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { OrderCard } from '@/components/orders';
import { useOrderActions } from '@/components/orders/actions';
import { usePrint } from '@/components/orders/print';
import { useLive } from '@/components/orders/use-live';
import { GROUPS, NO_FILTERS, PAYMENTS, search, sortBoard, type BranchNow, type Filters, type GroupId, type Order } from '@/lib/orders';
import { setBadge } from '@/lib/badges';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Board { orders: Order[] }
interface Around { channel: string; places: { branchId: string; branchName: string; restaurantName: string }[]; branches: BranchNow[] }
const TYPES = [{ id: 'ALL', label: 'All' }, { id: 'DELIVERY', label: 'Delivery' }, { id: 'PICKUP', label: 'Pickup' }, { id: 'DINE_IN', label: 'Dine-in' }];

export default function Orders() {
  const { c } = useTheme();
  const router = useRouter();
  /** `at` is new on every link to this tab, so a link wins over an earlier choice. */
  const link = useLocalSearchParams<{ group?: GroupId; at?: string; find?: string }>();
  const [chosen, setChosen] = useState<{ at?: string; group: GroupId }>({ group: 'ACTIVE' });
  const group: GroupId = chosen.at === link.at ? chosen.group : link.group ?? 'ACTIVE';
  const [text, setText] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);

  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const foundFor = useRef<string | undefined>(undefined);
  useFocusEffect(useCallback(() => {
    if (link.find !== '1' || foundFor.current === link.at) return;
    foundFor.current = link.at;
    // Android opens the keyboard only after the tab is in front.
    const timer = setTimeout(() => field.current?.focus(), 150);
    return () => clearTimeout(timer);
  }, [link.find, link.at]));

  const load = useLoad<Board>('/api/admin/orders/snapshot', { everyMs: 15_000 });
  const around = useLoad<Around>('/api/app/admin/orders', { everyMs: 60_000 });
  const { mutate, reload } = load;
  useLive(around.data?.channel, reload);
  const patch = useCallback((id: string, change: Partial<Order>) => mutate((d) => ({ ...d, orders: d.orders.map((o) => (o.id === id ? { ...o, ...change } : o)) })), [mutate]);
  const act = useOrderActions({ patch, reload });
  const print = usePrint();

  const found = useMemo(() => search(load.data?.orders ?? [], filters, text), [load.data, filters, text]);
  const rows = useMemo(() => sortBoard(found.filter(GROUPS.find((g) => g.id === group)!.match)), [found, group]);
  const unanswered = load.data?.orders.filter((o) => o.status === 'RECEIVED').length;
  useEffect(() => { if (unanswered !== undefined) setBadge('orders', unanswered); }, [unanswered]);
  const places = around.data?.places ?? [];
  const placeName = (p?: { restaurantName: string; branchName: string } | null) => (p ? `${p.restaurantName} · ${p.branchName}` : null);
  const active = Object.values(filters).filter((v) => v !== 'ALL').length;
  const paused = around.data?.branches.filter((b) => b.paused) ?? [];

  useQuickActions([
    { icon: 'search', label: 'Search an order', onPress: () => field.current?.focus() },
    paused.length > 0
      ? { icon: 'play', label: 'Pause or resume', onPress: () => router.push('/r/branches') }
      : { icon: 'pause', label: 'Pause orders', onPress: () => router.push('/r/branches') },
    { icon: 'map-outline', label: 'Live map', onPress: () => router.push('/r/riders') },
  ]);

  return (
    <Screen title="Orders" load={load} scroll={false}
      right={<IconButton icon="options-outline" label={active ? `Filters, ${active} on` : 'Filters'} dot={active > 0} onPress={() => setFiltering(true)} />}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField ref={field} value={text} onChangeText={setText} placeholder="Code, name, phone or dish" /></View>
        <Chips items={GROUPS.map((g) => ({ id: g.id, label: g.label, count: load.data ? found.filter(g.match).length : undefined }))} value={group} onChange={(id) => setChosen({ at: link.at, group: id })} />
      </>}>
      <FlashList
        data={rows}
        keyExtractor={(o) => o.id}
        extraData={act}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }}
        onScroll={onQuickScroll}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={paused.length > 0 ? (
          <View style={{ paddingBottom: space.md }}>
            {paused.map((b) => <Row key={b.id} raw icon="pause-circle" tone="danger" title={b.name} onPress={() => router.push('/r/branches')} right={<Txt v="small" color="danger" style={{ flexShrink: 1 }}>{b.label}</Txt>} />)}
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="receipt-outline" title={text || active ? 'No orders match' : 'No orders here'} action={text || active ? <Button kind="outline" title="Clear search and filters" onPress={() => { setText(''); setFilters(NO_FILTERS); }} /> : undefined} />}
        renderItem={({ item: o }) => (
          <OrderCard order={o} place={places.length > 1 ? placeName(o._label) : null} onPress={() => router.push({ pathname: '/r/orders/[id]', params: { id: o.id } })}
            actions={<>
              {act.buttons(o)}
              {print.can(o) && <Button kind="plain" icon="print-outline" title="Print" style={{ minHeight: 48 }} onPress={() => print.open(o)} />}
            </>} />
        )}
      />
      {act.sheets}
      {print.sheet}
      <Sheet open={filtering} onClose={() => setFiltering(false)} title="Filters">
        {places.length > 1 && <Choice title="Branch" items={[{ id: 'ALL', label: 'All' }, ...places.map((p) => ({ id: p.branchId, label: placeName(p)! }))]} value={filters.branch} onChange={(branch) => setFilters({ ...filters, branch })} />}
        <Choice title="Type" items={TYPES} value={filters.type} onChange={(type) => setFilters({ ...filters, type })} />
        <Choice title="Payment" items={PAYMENTS.map(({ id, label }) => ({ id, label }))} value={filters.payment} onChange={(payment) => setFilters({ ...filters, payment })} />
        <Button title={`Show ${found.length} orders`} onPress={() => setFiltering(false)} />
        {active > 0 && <Button kind="plain" title="Clear filters" onPress={() => setFilters(NO_FILTERS)} />}
      </Sheet>
    </Screen>
  );
}
const Gap = () => <View style={{ height: space.md }} />;
function Choice<T extends string>({ title, items, value, onChange }: { title: string; items: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return <View style={{ gap: space.sm }}><Txt v="small" color="muted">{title}</Txt><View style={{ marginHorizontal: -space.lg }}><Chips items={items} value={value} onChange={onChange} /></View></View>;
}
