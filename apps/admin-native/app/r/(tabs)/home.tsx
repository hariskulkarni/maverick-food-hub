import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, Chips, Empty, Row, Screen, Txt } from '@/components/ui';
import { useQuickActions } from '@/components/shell';
import { BranchCard } from '@/components/orders/branch';
import { CountTile } from '@/components/orders/count-tile';
import { HomeMore, SetupCard, type MoreData } from '@/components/orders/home-more';
import { SalesChart } from '@/components/orders/sales-chart';
import { money } from '@/lib/format';
import type { BranchNow, GroupId } from '@/lib/orders';
import { space } from '@/lib/theme';
import { setBadge } from '@/lib/badges';
import { useLoad } from '@/lib/use-load';

interface HomeData {
  restaurantName: string;
  branches: BranchNow[];
  kpi: { todayOrders: number; todayRevenue: number; pending: number; activeDeliveries: number; late: number; avgOrderValue: number };
  sales: { day: string; revenue: number }[];
  /** Only for the head of a group that shares its reports. */
  breakdown: { restaurantId: string; restaurantName: string; orders: number; revenue: number }[];
  noDelivery: { id: string; name: string }[];
}

export default function Home() {
  const router = useRouter();
  const [branch, setBranch] = useState('ALL');
  const q = branch === 'ALL' ? '' : `?branchId=${branch}`;
  const load = useLoad<HomeData>(`/api/app/admin/home${q}`, { everyMs: 60_000 });
  const more = useLoad<MoreData>(`/api/app/admin/home/more${q}`);
  // The chips stay while one branch loads for the first time.
  const all = useLoad<HomeData>(branch === 'ALL' ? null : '/api/app/admin/home');
  const d = load.data;
  const unanswered = branch === 'ALL' ? d?.kpi.pending : undefined;
  useEffect(() => { if (unanswered !== undefined) setBadge('orders', unanswered); }, [unanswered]);
  const branches = (d ?? all.data)?.branches ?? [];
  const shown = d?.branches.filter((b) => branch === 'ALL' || b.id === branch) ?? [];
  const orders = (group: GroupId) => router.push({ pathname: '/r/orders', params: { group, at: String(Date.now()), find: '' } });

  useQuickActions(branches.length === 0 ? [] : [
    { icon: 'search', label: 'Search an order', onPress: () => router.push({ pathname: '/r/orders', params: { group: 'ALL', at: String(Date.now()), find: '1' } }) },
    branches.some((b) => b.paused)
      ? { icon: 'play', label: 'Pause or resume', onPress: () => router.push('/r/branches') }
      : { icon: 'pause', label: 'Pause orders', onPress: () => router.push('/r/branches') },
    { icon: 'map-outline', label: 'Live map', onPress: () => router.push('/r/riders') },
  ]);

  return (
    <Screen title={(d ?? all.data)?.restaurantName ?? 'Today'} load={{ ...load, refresh: () => { void load.refresh(); void more.reload(); } }}
      top={branches.length > 1 ? <Chips items={[{ id: 'ALL', label: 'All branches' }, ...branches.map((b) => ({ id: b.id, label: b.name }))]} value={branch} onChange={setBranch} /> : undefined}>
      {d && branches.length === 0 && <Empty icon="business-outline" title="No branch yet" body="This outlet doesn’t have a branch yet, so there’s nothing to show here." />}
      {d && branches.length === 0 && more.data?.setup && <SetupCard setup={more.data.setup} onHidden={more.reload} />}
      {d && branches.length > 0 && (
        <>
          {(d.kpi.pending > 0 || d.kpi.late > 0 || d.noDelivery.length > 0) && (
            <Card tone="warning">
              <Txt v="heading" accessibilityRole="header">Needs you now</Txt>
              {d.kpi.pending > 0 && <Row icon="notifications" tone="warning" title={`${d.kpi.pending} waiting for your answer`} onPress={() => orders('PENDING')} />}
              {d.kpi.late > 0 && <Row icon="alarm" tone="danger" title={`${d.kpi.late} past the ready time`} onPress={() => orders('PREPARING')} />}
              {d.noDelivery.length > 0 && (
                <>
                  <Row icon="map" tone="warning" title="Delivery is off: the location is not set on the map" sub="Delivery orders are refused here until you set the map pin or draw a delivery zone. Pickup keeps working." />
                  {d.noDelivery.map((b) => <Txt key={b.id} v="strong" translate="no">{b.name}</Txt>)}
                </>
              )}
            </Card>
          )}

          {shown.map((b) => <BranchCard key={b.id} branch={b} onChanged={load.reload} />)}

          <Txt v="title" accessibilityRole="header" style={{ marginTop: space.sm }}>Today</Txt>
          <View key={branch} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <CountTile label="Revenue today" value={Math.round(d.kpi.todayRevenue)} show={money} icon="wallet" tone="success" />
            <CountTile label="Orders today" value={d.kpi.todayOrders} icon="receipt" tone="primary" onPress={() => orders('ALL')} />
            <CountTile label="Pending" value={d.kpi.pending} sub={d.kpi.pending > 0 ? 'Action required' : 'All caught up'} icon="notifications" tone={d.kpi.pending > 0 ? 'warning' : 'neutral'} onPress={() => orders('PENDING')} />
            <CountTile label="Late" value={d.kpi.late} sub="Past the ready time" icon="alarm" tone={d.kpi.late > 0 ? 'danger' : 'neutral'} onPress={() => orders('PREPARING')} />
            <CountTile label="Out for delivery" value={d.kpi.activeDeliveries} icon="bicycle" tone="info" onPress={() => orders('OUT')} />
            <CountTile label="Avg order value" value={d.kpi.avgOrderValue} show={money} sub="All orders so far" icon="stats-chart" />
          </View>

          <Txt v="title" accessibilityRole="header" style={{ marginTop: space.lg }}>Insights</Txt>
          <Card>
            <Txt v="heading" accessibilityRole="header">Revenue, last 14 days</Txt>
            <SalesChart data={d.sales} />
          </Card>

          {d.breakdown.length > 0 && (
            <Card>
              <Txt v="heading" accessibilityRole="header">By restaurant (today)</Txt>
              {d.breakdown.map((r) => (
                <View key={r.restaurantId} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                  <View style={{ flex: 1 }}><Txt v="strong" translate="no">{r.restaurantName}</Txt><Txt v="small" color="muted">{`${r.orders} orders`}</Txt></View>
                  <Txt v="strong" num>{money(Math.round(r.revenue))}</Txt>
                </View>
              ))}
            </Card>
          )}

          <HomeMore load={more} />
        </>
      )}
    </Screen>
  );
}
