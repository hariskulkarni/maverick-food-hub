import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { SalesChart } from '@/components/orders/sales-chart';
import { BarList, Section, Tiles } from '@/components/reports/parts';
import { Fact } from '@/components/riders/parts';
import { useQuickActions } from '@/components/shell';
import { Badge, Card, Empty, Row, Screen, Txt } from '@/components/ui';
import { money } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Sold { name: string; qty: number }
interface Figures {
  restaurantName: string; outlets: number; group: string[] | null; groupOff: number;
  figures: {
    sales: { day: string; revenue: number }[]; best: Sold[]; least: Sold[];
    riders: { riderId: string; name: string; completed: number; failed: number; avgDeliveryMin: number; rating: number }[];
    customers: { customers: number; repeatRate: number; avgOrderValue: number; avgOrdersPerCustomer: number };
    breakdown: { restaurantId: string; restaurantName: string; isParent: boolean; orders: number; revenue: number }[];
  } | null;
  dispatch: { readyTapRatePct: number | null; prep: { samples: number; p50Min: number; p90Min: number } | null; foodWaitingMin: number | null; riderWaitMin: number | null; prepErrorMin: number | null; onTimePct: number | null; orders: number; unassignedNow: number } | null;
}
const minutes = (v: number | null) => (v === null ? '—' : `${v} min`);
const percent = (v: number | null) => (v === null ? '—' : `${v}%`);
const sold = (list: Sold[]) => list.map((x) => ({ id: x.name, label: x.name, n: x.qty, text: String(x.qty), raw: true }));

export default function Reports() {
  const router = useRouter();
  const load = useLoad<Figures>('/api/app/admin/reports', { everyMs: 60_000 });
  const d = load.data;
  const f = d?.figures;
  const k = d?.dispatch;
  useQuickActions([
    { icon: 'download-outline', label: 'Download a report', onPress: () => router.push('/r/reports/download') },
    { icon: 'time-outline', label: 'Activity', onPress: () => router.push('/r/reports/activity') },
  ]);
  return (
    <Screen title="Reports" back load={load}>
      {d && !f && <Empty icon="business-outline" title="No branch yet" body="This outlet has no branch yet, so there is nothing to show here." />}
      {d && f && (
        <>
          <Card>
            <Txt color="muted">{d.group ? 'These figures cover your whole group:' : d.outlets > 1 ? `These figures cover all ${d.outlets} outlets of:` : 'These figures cover:'}</Txt>
            <Txt v="strong" translate="no">{d.group ? d.group.join(', ') : d.restaurantName}</Txt>
            {d.groupOff > 0 && <Txt v="small" color="muted">{`This restaurant heads a group of ${d.groupOff} restaurants. Reports show only its own data. To see the whole group, ask Flavrly support to turn on group report sharing.`}</Txt>}
            <Row icon="download-outline" tone="primary" title="Download a report" sub="CSV or Excel, for the days you choose" onPress={() => router.push('/r/reports/download')} />
          </Card>

          <Section title={d.group ? 'Sales of the group, 30 days' : 'Sales, 30 days'} sub={`Together ${money(f.sales.reduce((s, x) => s + x.revenue, 0))}. Press a bar to read a day.`}><SalesChart data={f.sales} /></Section>

          {d.group && f.breakdown.length > 0 && (
            <Section title="By restaurant, 30 days">
              <BarList items={f.breakdown.map((r) => ({ id: r.restaurantId, label: r.restaurantName, n: r.revenue, text: `${money(r.revenue)} · ${r.orders} orders`, raw: true }))} />
              <Fact label="Group total">{`${money(f.breakdown.reduce((s, r) => s + r.revenue, 0))} · ${f.breakdown.reduce((s, r) => s + r.orders, 0)} orders`}</Fact>
            </Section>
          )}

          <Section title="Best sellers, 30 days"><BarList items={sold(f.best)} /></Section>
          <Section title="Least sellers, 30 days"><BarList items={sold(f.least)} /></Section>

          <Section title="Kitchen and dispatch, 30 days" sub={k ? 'Press Food ready the moment food is packed. It times the arrival of the rider and sharpens your prep estimate.' : undefined}>
            {k ? (
              <View>
                <Fact label="Orders marked Food ready">{percent(k.readyTapRatePct)}</Fact>
                <Fact label="Usual time to cook">{k.prep ? `${k.prep.p50Min} min` : '—'}</Fact>
                <Fact label="9 of 10 orders are cooked within">{k.prep ? `${k.prep.p90Min} min` : '—'}</Fact>
                <Txt v="small" color="muted">{k.prep ? `From ${k.prep.samples} orders, computed every night.` : 'Cooking times are computed every night.'}</Txt>
                <Fact label="Food waiting for the rider">{minutes(k.foodWaitingMin)}</Fact>
                <Fact label="Rider waiting at your counter">{minutes(k.riderWaitMin)}</Fact>
                <Fact label="Error of the prep estimate">{k.prepErrorMin === null ? '—' : `±${k.prepErrorMin} min`}</Fact>
                <Fact label="On time against the promise">{percent(k.onTimePct)}</Fact>
                <Fact label="Delivery orders">{String(k.orders)}</Fact>
                <Fact label="Without a rider for over 5 min now">{String(k.unassignedNow)}</Fact>
              </View>
            ) : <Txt color="muted">Kitchen and dispatch figures are unavailable right now.</Txt>}
          </Section>

          <Txt v="heading" accessibilityRole="header">Customers</Txt>
          <Tiles items={[
            { label: 'Customers', value: String(f.customers.customers) }, { label: 'Order again', value: `${f.customers.repeatRate}%` },
            { label: 'Average order', value: money(f.customers.avgOrderValue) }, { label: 'Orders per customer', value: String(f.customers.avgOrdersPerCustomer) },
          ]} />

          <Section title="Riders, 30 days">
            {f.riders.length === 0 && <Txt color="muted">No data yet.</Txt>}
            {f.riders.map((r) => (
              <View key={r.riderId} style={{ gap: space.xs, paddingVertical: space.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <Txt v="strong" translate="no" style={{ flex: 1 }}>{r.name}</Txt>
                  <Badge text={r.rating.toFixed(1)} icon="star" />
                </View>
                <Txt v="small" color="muted">{`${r.completed} delivered, ${r.failed} failed, ${r.avgDeliveryMin} min on average`}</Txt>
              </View>
            ))}
          </Section>
        </>
      )}
    </Screen>
  );
}
