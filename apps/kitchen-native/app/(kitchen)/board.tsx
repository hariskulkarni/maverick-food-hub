import { useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { OrderCard } from '@/components/board/card';
import { RecallSheet, RefuseSheet } from '@/components/board/sheets';
import { Button, Chips, Empty, Skeleton, Tap, Txt } from '@/components/ui';
import { useBoard } from '@/lib/board';
import { useNow } from '@/lib/now';
import { COLUMNS, inColumn, STANDARD, type ColumnId, type Order } from '@/lib/orders';
import { setRestaurantScreen } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import { radius, space, useTheme } from '@/lib/theme';

const EMPTY: Record<ColumnId, string> = { new: 'No new orders', cooking: 'Nothing is being prepared', ready: 'Nothing is waiting' };

export default function Board() {
  const { c } = useTheme();
  const { me } = useSession();
  const { width } = useWindowDimensions();
  const { data, error, reload } = useBoard();
  const now = useNow();
  const [branch, setBranch] = useState('all');
  const [tab, setTab] = useState<ColumnId>('new');
  const [refusing, setRefusing] = useState<Order | null>(null);
  const [recall, setRecall] = useState(false);

  const branches = (me?.restaurants ?? []).flatMap((r) => r.branches.map((b) => ({ id: b.id, label: me!.restaurants.length > 1 ? (r.branches.length > 1 ? `${r.name}, ${b.name}` : r.name) : b.name })));
  // How the screen looks follows the first restaurant; each order follows its own.
  const own = data && (data.settings[branches[0]?.id ?? '']?.screen ?? Object.values(data.settings)[0]?.screen);
  const theme = own?.theme, textSize = own?.textSize;
  useEffect(() => { if (theme && textSize) setRestaurantScreen({ theme, textSize }); }, [theme, textSize]);

  if (!data) {
    return error
      ? <Empty icon="cloud-offline-outline" title={error.offline ? 'No connection' : 'The orders did not load'} body={error.message} action={<Button title="Try again" icon="refresh" onPress={() => void reload()} />} />
      : <View style={{ padding: space.lg }}><Skeleton height={180} count={3} /></View>;
  }
  const screenOf = (o: Order) => data.settings[o.branchId]?.screen ?? own ?? STANDARD;
  const orders = branch === 'all' ? data.orders : data.orders.filter((o) => o.branchId === branch);
  const wide = width >= 760;
  const columns = !wide && width >= 560 ? 2 : 1;
  const shown = wide ? COLUMNS : COLUMNS.filter((x) => x.id === tab);
  const many = branches.length > 1;

  return (
    <View style={{ flex: 1, paddingTop: space.sm, gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingRight: space.md }}>
        <View style={{ flex: 1 }}>
          {many && <Chips value={branch} onChange={setBranch} items={[
            { id: 'all', label: 'All', count: data.orders.length },
            ...branches.map((b) => { const its = data.orders.filter((o) => o.branchId === b.id); return { ...b, raw: true, count: its.length, alert: its.some((o) => o.status === 'RECEIVED') }; }),
          ]} />}
        </View>
        <Button kind="outline" icon="time" title="Last finished" onPress={() => setRecall(true)} />
      </View>
      {!wide && (
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: space.xs, paddingHorizontal: space.sm }}>
          {COLUMNS.map((x) => <ColumnHead key={x.id} column={x} count={inColumn(orders, x.id).length} on={tab === x.id} onPress={() => setTab(x.id)} />)}
        </View>
      )}
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {shown.map((x) => {
          const list = inColumn(orders, x.id);
          return (
            <View key={x.id} style={{ flex: 1, paddingHorizontal: space.xs }}>
              {wide && <ColumnHead column={x} count={list.length} />}
              <FlashList
                key={`${x.id}${columns}`}
                data={list} extraData={now} keyExtractor={(o) => o.id} numColumns={columns} masonry={columns > 1}
                renderItem={({ item }) => <View style={{ padding: space.xs }}><OrderCard order={item} now={now} screen={screenOf(item)} restaurant={many ? branches.find((b) => b.id === item.branchId)?.label : undefined} onRefuse={setRefusing} /></View>}
                ListEmptyComponent={<View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.xxl }}><Ionicons name="checkmark-circle-outline" size={44} color={c.muted} /><Txt v="heading" color="muted" style={{ textAlign: 'center' }}>{EMPTY[x.id]}</Txt></View>}
                contentContainerStyle={{ paddingBottom: space.xxl }}
              />
            </View>
          );
        })}
      </View>
      {refusing && <RefuseSheet key={refusing.id} order={refusing} onClose={() => setRefusing(null)} />}
      {recall && <RecallSheet onClose={() => setRecall(false)} screenOf={screenOf} />}
    </View>
  );
}

function ColumnHead({ column: x, count, on, onPress }: { column: (typeof COLUMNS)[number]; count: number; on?: boolean; onPress?: () => void }) {
  const { c } = useTheme();
  const urgent = x.id === 'new' && count > 0;
  const bg = urgent ? c.danger : on || !onPress ? c.primarySoft : c.card;
  const fg = urgent ? c.card : on || !onPress ? c.onPrimarySoft : c.muted;
  const style = { minHeight: onPress ? 64 : 52, marginHorizontal: onPress ? 0 : space.xs, marginBottom: onPress ? 0 : space.xs, borderRadius: radius.md, backgroundColor: bg, flexDirection: onPress ? 'column' : 'row', alignItems: 'center', justifyContent: 'center', gap: onPress ? 0 : space.sm, paddingHorizontal: space.sm, borderWidth: 2, borderColor: on ? c.text : bg } as const;
  const body = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Ionicons name={x.icon} size={22} color={fg} /><Txt v="heading" num style={{ color: fg }}>{count}</Txt></View>
      <Txt v={onPress ? 'small' : 'heading'} numberOfLines={1} adjustsFontSizeToFit style={{ color: fg }}>{x.title}</Txt>
    </>
  );
  return onPress ? <Tap feel="select" onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={x.title} accessibilityValue={{ text: String(count) }} style={[style, { flex: 1 }]}>{body}</Tap>
    : <View accessible accessibilityRole="header" style={style}>{body}</View>;
}
