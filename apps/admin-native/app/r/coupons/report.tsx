import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Line, ListScreen, Tiles, Heading } from '@/components/coupons/parts';
import { useKept } from '@/components/platform/hooks';
import { Badge, Button, Card, Chips, Empty, StatTile, Txt } from '@/components/ui';
import { channelName, rate, type Report } from '@/lib/coupons';
import { day, dayClock, money } from '@/lib/format';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function CampaignReport() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { c } = useTheme();
  const [range, setRange] = useState<'7d' | '30d' | '90d'>('30d');
  const load = useKept(useLoad<Report>(`/api/app/admin/coupons/campaigns/${id}/report?range=${range}`, { everyMs: 60_000 }));
  const r = load.data;
  const online = r && r.redeemed ? Math.round((r.onlineCount / r.redeemed) * 100) : 0;

  return (
    <ListScreen title="Campaign report" load={load} rows={r?.recent ?? []}
      top={<Chips value={range} onChange={setRange} items={[{ id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }, { id: '90d', label: '90 days' }]} />}
      footer={<Button kind="soft" icon="qr-code-outline" title="View QR poster" onPress={() => router.push({ pathname: '/r/coupons/poster', params: { id } })} />}
      header={r && <View style={{ gap: space.md, opacity: load.busy ? 0.5 : 1 }}>
        <Txt v="title" translate="no">{r.name}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><Badge text={channelName(r.channel)} /><Txt v="strong" translate="no">{r.code}</Txt></View>
        <Txt v="small" color="muted">{`${day(r.from)} – ${day(r.to)}`}</Txt>
        <Tiles>
          <StatTile icon="cash" tone="success" label="Revenue" value={money(r.revenue)} sub="Order totals (incl. tax)" />
          <StatTile icon="pricetag" label="Discount cost" value={money(r.totalDiscount)} sub="Total amount discounted" />
          <StatTile icon="stats-chart" tone={r.netRoi >= 0 ? 'success' : 'danger'} label="Net ROI" value={money(r.netRoi)} sub={r.netRoi >= 0 ? 'Revenue − discount' : 'Net loss'} />
          <StatTile icon="ticket" label="Redeemed" value={String(r.redeemed)} sub="In selected range" />
          <StatTile icon="mail" label="Distributed" value={r.distributed.toLocaleString('en-IN')} sub="Receipts / emails sent" />
          <StatTile icon="trending-up" label="Conversion" value={r.distributed > 0 ? rate(r.conversionRate) : '—'} sub="Redeemed / distributed" />
          <StatTile icon="albums" label="Issued" value={r.maxUses ? String(r.maxUses) : 'No limit'} sub="Cap on total redemptions" />
        </Tiles>
        {r.redeemed > 0 && (
          <Card>
            <Heading>Channel breakdown</Heading>
            <View importantForAccessibility="no-hide-descendants" style={{ height: 12, borderRadius: radius.pill, flexDirection: 'row', overflow: 'hidden', gap: 2 }}>
              <View style={{ flex: r.onlineCount, backgroundColor: c.primary }} /><View style={{ flex: r.dineInCount, backgroundColor: c.warning }} />
            </View>
            <Line label="Online" value={`${r.onlineCount} (${online}%)`} />
            <Line label="Dine-in" value={`${r.dineInCount} (${100 - online}%)`} />
          </Card>
        )}
        <Heading>Recent redemptions</Heading>
        {r.recent.length === 50 && <Txt v="small" color="muted">Latest 50</Txt>}
      </View>}
      empty={<Empty icon="ticket-outline" title="No redemptions in the selected range yet." />}
      render={(x) => (
        <Card>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <Txt v="strong" translate="no">{x.orderCode ?? '—'}</Txt>
            <Badge text={x.dineIn ? 'Dine-in' : 'Online'} tone={x.dineIn ? 'warning' : 'neutral'} />
          </View>
          <Txt v="small" color="muted">{dayClock(x.at)}</Txt>
          <Line label="Customer" value={x.phone} raw />
          <Line label="Order total" value={money(x.total)} />
          <Line label="Amount off" value={`−${money(x.amountOff)}`} />
        </Card>
      )} />
  );
}
