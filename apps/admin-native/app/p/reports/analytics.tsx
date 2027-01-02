import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { PeakHours, SalesChart } from '@/components/orders/sales-chart';
import { BarList, Section, Tiles } from '@/components/reports/parts';
import { Badge, Row, Screen, Txt } from '@/components/ui';
import { money } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Figures {
  kpi: { restaurants: number; pending: number; customers: number; riders: number; online: number; orders30: number; gmv30: number; todayOrders: number; todayGmv: number };
  series: { day: string; gmv: number }[]; restaurants: { restaurantId: string | null; name: string; orders: number; gmv: number }[]; products: { name: string; qty: number }[];
  peaks: { hour: number; count: number }[]; mix: { method: string; count: number; gmv: number }[];
  riders: { name: string; deliveries: number; earnings: number; rating: number | null }[]; spend: { label: string; count: number }[];
}
const METHOD: Record<string, string> = { RAZORPAY: 'Razorpay', PHONEPE: 'PhonePe', COD: 'Cash', WALLET: 'Wallet', YOUPI: 'Flavrly PG' };

export default function Analytics() {
  const router = useRouter();
  const load = useLoad<Figures>('/api/app/admin/reports/platform/analytics', { everyMs: 60_000 });
  const d = load.data;
  const all = d?.mix.reduce((s, m) => s + m.gmv, 0) || 1;
  return (
    <Screen title="Deep analytics" sub="Last 30 days, all restaurants" back load={load}>
      {d && (
        <>
          <Tiles items={[
            { label: 'GMV, 30 days', value: money(d.kpi.gmv30), sub: `${d.kpi.orders30} orders` }, { label: 'GMV today', value: money(d.kpi.todayGmv), sub: `${d.kpi.todayOrders} orders` },
            { label: 'Restaurants', value: String(d.kpi.restaurants), sub: `${d.kpi.pending} pending` }, { label: 'Customers', value: String(d.kpi.customers) },
            { label: 'Riders online', value: `${d.kpi.online} / ${d.kpi.riders}` },
          ]} />
          <Section title="GMV by day" sub="Press a bar to read a day."><SalesChart data={d.series.map((s) => ({ day: s.day, revenue: s.gmv }))} /></Section>
          <Section title="Peak hours, 14 days" sub="Press a bar to read an hour."><PeakHours data={d.peaks} /></Section>
          <Section title="Top restaurants by GMV, 30 days">
            {d.restaurants.length === 0 && <Txt color="muted">No data yet.</Txt>}
            {d.restaurants.map((r, i) => (
              // A restaurant with two branches in the top ten stands here twice, as on the website.
              <Row key={i} raw title={r.name} sub={`${money(r.gmv)} · ${r.orders}`} onPress={r.restaurantId ? () => router.push(`/p/restaurants/${r.restaurantId}`) : undefined} />
            ))}
          </Section>
          <Section title="Top dishes, 30 days"><BarList items={d.products.map((p) => ({ id: p.name, label: p.name, n: p.qty, text: String(p.qty), raw: true }))} /></Section>
          <Section title="How customers pay, 30 days"><BarList items={d.mix.map((m) => ({ id: m.method, label: METHOD[m.method] ?? m.method, n: m.gmv, text: `${money(m.gmv)} · ${Math.round((m.gmv / all) * 100)}%` }))} /></Section>
          <Section title="Size of an order, 30 days"><BarList items={d.spend.map((s) => ({ id: s.label, label: s.label, n: s.count, text: `${s.count} orders` }))} /></Section>
          <Section title="Riders with the most earnings, all time">
            {d.riders.length === 0 && <Txt color="muted">No data yet.</Txt>}
            {d.riders.map((r, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Txt v="strong" translate="no">{r.name}</Txt>
                  <Txt v="small" color="muted">{`${r.deliveries} deliveries`}</Txt>
                </View>
                <Badge text={r.rating === null ? 'New' : r.rating.toFixed(1)} icon="star" />
                <Txt v="strong" num>{money(r.earnings)}</Txt>
              </View>
            ))}
          </Section>
        </>
      )}
    </Screen>
  );
}
