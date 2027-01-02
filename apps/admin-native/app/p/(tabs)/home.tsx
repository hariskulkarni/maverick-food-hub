import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { StatusBadge } from '@/components/orders';
import { AlertCard, SosCard, useLiveOps } from '@/components/platform/alerts';
import { Kpi, SalesChart, Share } from '@/components/platform/chart';
import { STATUS_MIX } from '@/components/platform/rules';
import { useQuickActions, type QuickAction } from '@/components/shell';
import { Badge, Button, Card, Row, Screen, Skeleton, StatTile, Txt } from '@/components/ui';
import { API_BASE } from '@/lib/api';
import { ago, clock, day, money } from '@/lib/format';
import { statusLabel } from '@/lib/orders';
import { useSession } from '@/lib/session';
import { radius, space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Dashboard {
  now: string; canSeeOrders: boolean;
  restaurants: number; pendingRestaurants: number; suspendedRestaurants: number; totalOrders: number; totalCustomers: number;
  gmvLifetime: number | null; gmvThis: number | null; gmvDelta: number | null; ordersThisWeek: number; ordersDelta: number; customersThisWeek: number; customersDelta: number;
  ridersOnline: number; totalRiders: number; ridersWithPendingApp: number;
  dailyGmv: number[] | null; dailyOrders: number[];
  statusCounts: { status: string; count: number }[]; totalStatus: number;
  topRestaurantRows: { branchId: string; restaurantName: string; logoUrl?: string | null; gmv: number | null; orders: number }[];
  topRiderRows: { riderId: string; name: string; earnings: number; trips: number }[];
  latestOrders: { id: string; code: string; status: string; fulfillmentType: string; total: string; placedAt: string; restaurant: string }[];
}
const tiles = { flexDirection: 'row', flexWrap: 'wrap', gap: space.md } as const;
const n = (v: number) => v.toLocaleString('en-IN');
const Head = ({ children }: { children: string }) => <Txt v="heading" accessibilityRole="header" style={{ marginTop: space.sm }}>{children}</Txt>;

export default function PlatformHome() {
  const router = useRouter();
  const { me } = useSession();
  const load = useLoad<Dashboard>('/api/app/admin/platform/dashboard', { everyMs: 30_000, on: ['orders', 'riders', 'approvals'] });
  const live = useLiveOps();
  const d = load.data;
  const ops = live.load.data;
  const sees = (cap: string) => !!me?.can.includes(cap);
  const refresh = () => { void load.refresh(); void live.load.refresh(); };
  const orders = (params: Record<string, string>) => router.navigate({ pathname: '/p/orders', params: { ...params, at: String(Date.now()) } });
  const restaurants = (status: string) => router.push({ pathname: '/p/restaurants', params: { status } });
  const quick: (QuickAction & { needs: string })[] = [
    { needs: 'ops:read', icon: 'alert-circle', label: 'Needs attention', onPress: () => router.push('/p/orders/attention') },
    { needs: 'ops:write', icon: 'scan', label: 'Check all orders now', onPress: () => void live.scan() },
    { needs: 'ops:read', icon: 'map', label: 'Live map', onPress: () => router.navigate('/p/live') },
    { needs: 'ops:write', icon: 'shield-checkmark', label: 'Approvals', onPress: () => router.navigate('/p/approvals') },
    { needs: 'restaurants:read', icon: 'storefront', label: 'Restaurants', onPress: () => restaurants('') },
  ];
  useQuickActions(quick.filter((x) => sees(x.needs)));
  const bad = (v: number) => (v > 0 ? 'warning' : 'neutral');

  return (
    <Screen title="Platform overview" sub={d && `${day(d.now)}, ${clock(d.now)} India time`} load={{ ...load, refresh }}>
      {ops?.sos.map((s) => <SosCard key={s.id} sos={s} />)}

      {sees('ops:read') && (
        <>
          <Head>Needs attention now</Head>
          {ops ? (
            <>
              {live.load.error && <Txt v="small" color="warning">{`Live operations are not up to date. Last loaded ${ago(new Date(live.load.at!))}.`}</Txt>}
              {live.alerts.length === 0
                ? <Card tone="success"><Badge text="All clear" tone="success" icon="checkmark-circle" /><Txt>No order is stuck.</Txt></Card>
                : live.alerts.slice(0, 2).map((a) => <AlertCard key={a.id} alert={a} busy={live.busy === a.id} canAct={live.canAct} act={live.act} />)}
              {live.alerts.length > 2 && <Button kind="soft" icon="list" title={`See all ${live.alerts.length} alerts`} onPress={() => router.push('/p/orders/attention')} />}
              <View style={tiles}>
                <StatTile label="Payment pending" value={n(ops.counts.pendingPayment)} icon="card" tone={bad(ops.counts.pendingPayment)} onPress={() => orders({ status: 'PAYMENT_PENDING', day: 'all' })} />
                <StatTile label="Payments failed today" value={n(ops.counts.paymentFailedToday)} icon="close-circle" tone={bad(ops.counts.paymentFailedToday)} onPress={() => orders({ status: 'PAYMENT_FAILED', day: 'today' })} />
                <StatTile label="Closed branches" value={n(ops.counts.pausedBranches)} sub="Paused or switched off" icon="pause-circle" tone={bad(ops.counts.pausedBranches)} onPress={() => restaurants('PAUSED')} />
                <StatTile label="Cash to collect" value={money(ops.counts.codPendingSum)} sub={`${ops.counts.codPendingCount} orders`} icon="cash" />
              </View>
            </>
          ) : live.load.error
            ? <Card tone="warning"><Txt v="strong" color="warning">Live operations did not load.</Txt><Txt>{live.load.error.message}</Txt><Button small style={{ minHeight: 48 }} kind="outline" icon="refresh" title="Try again" onPress={live.load.refresh} /></Card>
            : <Skeleton count={1} />}
        </>
      )}

      {d && (d.pendingRestaurants > 0 || d.suspendedRestaurants > 0 || d.ridersWithPendingApp > 0) && (
        <Card>
          <Txt v="heading" accessibilityRole="header">Work waiting</Txt>
          {d.pendingRestaurants > 0 && <Row title="Restaurants waiting for approval" icon="storefront" tone="warning" right={n(d.pendingRestaurants)} onPress={() => restaurants('PENDING')} />}
          {d.ridersWithPendingApp > 0 && <Row title="Rider applications" sub="Waiting for a decision" icon="bicycle" tone="warning" right={n(d.ridersWithPendingApp)} onPress={sees('riders:read') ? () => router.push('/p/riders/applications') : undefined} />}
          {d.suspendedRestaurants > 0 && <Row title="Suspended restaurants" icon="ban" tone="danger" right={n(d.suspendedRestaurants)} onPress={() => restaurants('SUSPENDED')} />}
        </Card>
      )}

      {d && (
        <>
          <Head>Last 7 days</Head>
          <View style={tiles}>
            {d.gmvThis !== null && <Kpi label="Sales" value={money(d.gmvThis)} delta={d.gmvDelta ?? 0} data={d.dailyGmv?.slice(-14)} icon="wallet" tone="primary" />}
            <Kpi label="Orders" value={n(d.ordersThisWeek)} delta={d.ordersDelta} data={d.dailyOrders.slice(-14)} icon="receipt" tone="success" />
            <Kpi label="New customers" value={n(d.customersThisWeek)} delta={d.customersDelta} icon="people" tone="info" />
            <StatTile label="Riders online" value={`${n(d.ridersOnline)} / ${n(d.totalRiders)}`} icon="bicycle" tone="success" onPress={d.canSeeOrders ? () => router.navigate('/p/live') : undefined} />
          </View>

          {d.dailyGmv && <SalesChart data={d.dailyGmv} />}

          <Card style={{ gap: space.md }}>
            <Txt v="heading" accessibilityRole="header">Orders by state, last 30 days</Txt>
            {d.totalStatus === 0 ? <Txt color="muted">No orders in the last 30 days.</Txt>
              : d.statusCounts.map((s) => <Share key={s.status} label={STATUS_MIX[s.status]?.label ?? statusLabel(s.status)} count={s.count} total={d.totalStatus} tone={STATUS_MIX[s.status]?.tone ?? 'warning'} />)}
          </Card>

          <Card>
            <Txt v="heading" accessibilityRole="header">Top restaurants, last 30 days</Txt>
            {d.topRestaurantRows.length === 0 && <Txt color="muted">No paid orders yet.</Txt>}
            {d.topRestaurantRows.map((r, i) => (
              <View key={r.branchId} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 }}>
                <Txt v="heading" color="muted" num>{i + 1}</Txt>
                {r.logoUrl ? <Image source={new URL(r.logoUrl, API_BASE).href} contentFit="cover" style={{ width: 40, height: 40, borderRadius: radius.sm }} /> : null}
                <View style={{ flex: 1 }}><Txt v="strong" translate="no">{r.restaurantName}</Txt><Txt v="small" color="muted">{`${n(r.orders)} orders`}</Txt></View>
                {r.gmv !== null && <Txt v="strong" num>{money(r.gmv)}</Txt>}
              </View>
            ))}
            {sees('restaurants:read') && <Button kind="soft" icon="storefront" title="All restaurants" onPress={() => restaurants('')} />}
          </Card>

          {sees('riders:read') && (
            <Card>
              <Txt v="heading" accessibilityRole="header">Top riders, last 30 days</Txt>
              {d.topRiderRows.length === 0 && <Txt color="muted">No deliveries yet.</Txt>}
              {d.topRiderRows.map((r, i) => (
                <View key={r.riderId} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56 }}>
                  <Txt v="heading" color="muted" num>{i + 1}</Txt>
                  <View style={{ flex: 1 }}><Txt v="strong" translate="no">{r.name}</Txt><Txt v="small" color="muted">{`${n(r.trips)} trips`}</Txt></View>
                  <Txt v="strong" num>{money(r.earnings)}</Txt>
                </View>
              ))}
            </Card>
          )}

          {d.canSeeOrders && (
            <Card>
              <Txt v="heading" accessibilityRole="header">Latest orders</Txt>
              {d.latestOrders.length === 0 && <Txt color="muted">No orders yet.</Txt>}
              {d.latestOrders.map((o) => (
                <Card key={o.id} onPress={() => router.push(`/p/orders/${o.id}`)} label={`Order ${o.code}, ${statusLabel(o.status, o.fulfillmentType)}, ${money(o.total)}`} style={{ padding: space.md }}>
                  <View style={{ flexDirection: 'row', gap: space.sm }}><Txt v="strong" translate="no" style={{ flex: 1 }}>{o.code}</Txt><Txt v="strong" num>{money(o.total)}</Txt></View>
                  <Txt v="small" color="muted" translate="no" numberOfLines={1}>{o.restaurant}</Txt>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><StatusBadge status={o.status} type={o.fulfillmentType} /><Txt v="small" color="muted">{ago(o.placedAt)}</Txt></View>
                </Card>
              ))}
              <Button kind="soft" icon="receipt" title="All orders" onPress={() => orders({})} />
            </Card>
          )}

          <Head>Since the start</Head>
          <View style={tiles}>
            <StatTile label="Restaurants" value={n(d.restaurants)} icon="storefront" />
            <StatTile label="Customers" value={n(d.totalCustomers)} icon="people" />
            <StatTile label="Orders" value={n(d.totalOrders)} icon="receipt" />
            {d.gmvLifetime !== null && <StatTile label="Sales" value={money(d.gmvLifetime)} sub="Online, wallet and cash" icon="wallet" />}
          </View>
        </>
      )}
    </Screen>
  );
}
