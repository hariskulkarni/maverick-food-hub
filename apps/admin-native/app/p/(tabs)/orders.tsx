import { useState } from 'react';
import { ActivityIndicator, RefreshControl, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { OrderCard } from '@/components/orders';
import { useDebounced, useKept } from '@/components/platform/hooks';
import { ALL_ORDERS, ORDER_DAYS, ORDER_PAYMENTS, ORDER_STATUSES, ordersPath, readDay, type OrderFilters } from '@/components/platform/rules';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Button, Chips, Empty, Field, IconButton, Row, Screen, SearchField, Sheet, Txt } from '@/components/ui';
import { day, money } from '@/lib/format';
import { statusLabel, TYPE_LABEL, type Order } from '@/lib/orders';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface OrderRow extends Pick<Order, 'id' | 'code' | 'status' | 'placedAt' | 'total' | 'paymentMethod' | 'fulfillmentType' | 'payments' | 'customer' | 'assignment'> {
  branch: { name: string; restaurant: { name: string } };
}
interface List { orders: OrderRow[]; totalMatching: number; matchingGmv: number; avgOrderValue: number; avgFulfillMin: number; max: number; restaurants: { id: string; name: string }[] }
const PAGE = 30;
const STATUS_CHIPS = [{ id: '', label: 'All' }, ...ORDER_STATUSES.map((id) => ({ id, label: statusLabel(id) }))];
const TYPE_CHIPS = [{ id: '', label: 'All' }, ...Object.entries(TYPE_LABEL).map(([id, label]) => ({ id, label }))];

export default function PlatformOrders() {
  const { c } = useTheme();
  const router = useRouter();
  const p = useLocalSearchParams<{ status?: string; day?: string; restaurantId?: string; at?: string }>();
  const fromLink = (): OrderFilters => ({ ...ALL_ORDERS, status: p.status ?? '', day: p.day ?? ALL_ORDERS.day, restaurantId: p.restaurantId ?? '' });
  const [f, setF] = useState(fromLink);
  const [link, setLink] = useState(p.at);
  const [text, setText] = useState('');
  const [take, setTake] = useState(PAGE);
  const [open, setOpen] = useState(false);
  const set = (x: Partial<OrderFilters>) => { setF((old) => ({ ...old, ...x })); setTake(PAGE); };
  // A tile of the home screen was pressed: its filter replaces the one left here.
  if (p.at !== link) { setLink(p.at); setF(fromLink()); setText(''); setTake(PAGE); }

  const q = useDebounced(text);
  const load = useKept(useLoad<List>(ordersPath(f, q, take), { everyMs: 15_000, on: 'orders' }));
  const d = load.data;
  const rows = d?.orders ?? [];
  const more = !!d && rows.length < Math.min(d.totalMatching, d.max);
  const dayName = ORDER_DAYS.find((x) => x.id === f.day)?.label ?? day(`${f.day}T00:00:00+05:30`);
  const extra = [f.payment, f.type, f.restaurantId, f.day !== ALL_ORDERS.day].filter(Boolean).length;

  const show = (x: Partial<OrderFilters>) => { setText(''); set({ ...ALL_ORDERS, ...x }); };
  useQuickActions([
    { icon: 'alert-circle', label: 'Needs attention', onPress: () => router.push('/p/orders/attention') },
    { icon: 'today', label: 'Orders today', onPress: () => show({ day: 'today' }) },
    { icon: 'card', label: 'Payments failed today', onPress: () => show({ day: 'today', status: 'PAYMENT_FAILED' }) },
    { icon: 'options', label: 'Filters', onPress: () => setOpen(true) },
  ]);

  return (
    <Screen title="All orders" sub={dayName} load={load} scroll={false}
      right={<IconButton icon="options" label={extra ? `Filters, ${extra} in use` : 'Filters'} dot={extra > 0} onPress={() => setOpen(true)} />}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={(t) => { setText(t); setTake(PAGE); }} placeholder="Order code, customer or phone" /></View>
        <Chips items={STATUS_CHIPS} value={f.status} onChange={(status) => set({ status })} />
      </>}>
      <FlashList data={rows} keyExtractor={(o) => o.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        keyboardShouldPersistTaps="handled" onEndReachedThreshold={0.6}
        onEndReached={() => { if (more && !load.busy) setTake((t) => t + PAGE); }}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={d && rows.length ? (
          <View accessible style={{ paddingBottom: space.md }}>
            <Txt v="strong" num>{`${d.totalMatching.toLocaleString('en-IN')} orders, sales ${money(d.matchingGmv)}`}</Txt>
            <Txt v="small" color="muted" num>{`Average ${money(d.avgOrderValue)}`}</Txt>
            {d.avgFulfillMin > 0 && <Txt v="small" color="muted" num>{`${d.avgFulfillMin} min from order to delivery`}</Txt>}
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="receipt-outline" title="No orders match" body="Try another day or state." action={<Button kind="soft" icon="refresh" title="Clear the filters" onPress={() => { setText(''); set(ALL_ORDERS); }} />} />}
        ListFooterComponent={load.busy ? <ActivityIndicator color={c.primary} style={{ padding: space.lg }} />
          : d && rows.length >= d.max && d.totalMatching > d.max ? <Txt v="small" color="muted" style={{ padding: space.lg, textAlign: 'center' }}>{`These are the newest ${d.max}. Search or filter to find older orders.`}</Txt> : null}
        renderItem={({ item: o }) => (
          <OrderCard order={{ ...o, branchId: '', subtotal: o.total, items: [] }} place={`${o.branch.restaurant.name} · ${o.branch.name}`} onPress={() => router.push(`/p/orders/${o.id}`)} />
        )} />
      <FilterSheet key={String(open)} open={open} onClose={() => setOpen(false)} f={f} set={set} restaurants={d?.restaurants ?? []} />
    </Screen>
  );
}

function FilterSheet({ open, onClose, f, set, restaurants }: { open: boolean; onClose: () => void; f: OrderFilters; set: (x: Partial<OrderFilters>) => void; restaurants: List['restaurants'] }) {
  const [dayText, setDayText] = useState('');
  const [bad, setBad] = useState(false);
  const [find, setFind] = useState('');
  const edge = { marginHorizontal: -space.lg } as const;
  const chosen = restaurants.find((r) => r.id === f.restaurantId);
  const hits = find.trim() ? restaurants.filter((r) => r.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 6) : [];
  const useDay = () => { const key = readDay(dayText); setBad(!key); if (key) { set({ day: key }); onClose(); } };
  return (
    <Sheet open={open} onClose={onClose} title="Filters">
      <Txt v="strong">Time</Txt>
      <View style={edge}><Chips items={ORDER_DAYS} value={f.day} onChange={(d) => set({ day: d })} /></View>
      <Field label="Or one day" value={dayText} onChangeText={(t) => { setDayText(t); setBad(false); }} placeholder="31/12/2026" keyboardType="numbers-and-punctuation" returnKeyType="done" onSubmitEditing={useDay} error={bad ? 'Write the day as 31/12/2026.' : null} />
      {dayText ? <Button kind="soft" title="Show this day" onPress={useDay} /> : null}
      <Txt v="strong">Payment</Txt>
      <View style={edge}><Chips items={ORDER_PAYMENTS} value={f.payment} onChange={(payment) => set({ payment })} /></View>
      <Txt v="strong">Order type</Txt>
      <View style={edge}><Chips items={TYPE_CHIPS} value={f.type} onChange={(type) => set({ type })} /></View>
      <Txt v="strong">Restaurant</Txt>
      {chosen ? <Row raw title={chosen.name} icon="storefront" tone="primary" right={<IconButton icon="close" label="All restaurants" onPress={() => set({ restaurantId: '' })} />} />
        : <SearchField value={find} onChangeText={setFind} placeholder="Find a restaurant" />}
      {!chosen && hits.map((r) => <Row key={r.id} raw title={r.name} icon="storefront" onPress={() => { set({ restaurantId: r.id }); setFind(''); }} />)}
      <Button title="Show orders" onPress={onClose} />
      <Button kind="outline" title="Clear the filters" onPress={() => { set({ ...ALL_ORDERS, status: f.status }); onClose(); }} />
    </Sheet>
  );
}
