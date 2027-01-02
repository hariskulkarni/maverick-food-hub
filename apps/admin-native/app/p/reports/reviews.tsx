import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { BarList, Section, Tiles } from '@/components/reports/parts';
import { Badge, Button, Card, Screen, Txt } from '@/components/ui';
import { day } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Low { id: string; source: 'in-app' | 'google'; rating: number; comment: string | null; at: string; restaurantId: string | null; restaurantName: string | null; orderId: string | null; orderCode: string | null }
interface Reviews {
  averages: { food: number | null; delivery: number | null; overall: number | null }; counts: { feedback: number }; distribution: Record<string, number>;
  trend: { day: string; count: number; avgOverall: number | null }[]; google: { count: number; average: number | null }; lowStar: Low[];
}
const two = (n: number | null) => (n === null ? '–' : n.toFixed(2));

export default function ReviewAnalytics() {
  const router = useRouter();
  const load = useLoad<Reviews>('/api/platform/reviews-analytics?days=30', { everyMs: 60_000 });
  const d = load.data;
  return (
    <Screen title="Review analytics" sub="All restaurants, last 30 days" back load={load}>
      {d && (
        <>
          <Tiles items={[
            { label: 'Food', value: two(d.averages.food) }, { label: 'Delivery', value: two(d.averages.delivery) },
            { label: 'Overall', value: two(d.averages.overall), sub: `${d.counts.feedback} reviews in the app` }, { label: 'Google', value: two(d.google.average), sub: `${d.google.count} reviews` },
          ]} />
          <Section title="Overall rating"><BarList items={[5, 4, 3, 2, 1].map((s) => ({ id: String(s), label: `${s}★`, n: d.distribution[s] ?? 0, text: String(d.distribution[s] ?? 0) }))} /></Section>
          <Section title="Reviews by day" sub="How many, and their average">
            <BarList empty="No reviews in range." items={d.trend.map((t) => ({ id: t.day, label: day(`${t.day}T12:00:00+05:30`), n: t.count, text: `${t.count} · ${two(t.avgOverall)}` }))} />
          </Section>
          <Txt v="heading" accessibilityRole="header">Reviews with 1 or 2 stars</Txt>
          {d.lowStar.length === 0 && <Txt color="muted">None.</Txt>}
          {d.lowStar.map((l) => (
            <Card key={`${l.source}-${l.id}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Badge text={`${l.rating}★`} tone="danger" />
                <Txt v="small" color="muted" style={{ flex: 1 }}>{l.source === 'google' ? 'Google' : 'In the app'}</Txt>
                <Txt v="small" color="muted">{day(l.at)}</Txt>
              </View>
              {l.comment ? <Txt translate="no">{l.comment}</Txt> : null}
              {l.restaurantName && <Txt v="strong" translate="no">{l.restaurantName}</Txt>}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {l.restaurantId && <Button small kind="outline" icon="storefront-outline" title="Restaurant" style={{ minHeight: 48 }} onPress={() => router.push(`/p/restaurants/${l.restaurantId}`)} />}
                {l.orderId && <Button small kind="outline" icon="receipt-outline" title={`Order ${l.orderCode ?? ''}`} style={{ minHeight: 48 }} onPress={() => router.push(`/p/orders/${l.orderId}`)} />}
              </View>
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
