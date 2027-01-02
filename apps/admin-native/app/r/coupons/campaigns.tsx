import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Bar, Line, ListScreen, Tiles } from '@/components/coupons/parts';
import { Pick } from '@/components/menu/parts';
import { Badge, Button, Card, Chips, Empty, SearchField, StatTile, Txt } from '@/components/ui';
import { campaignOff, channelName, LIFE, period, rate, type Campaign, type Campaigns, type Lifecycle } from '@/lib/coupons';
import { money } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const NEW = '/r/coupons/campaign';

export default function CouponCampaigns() {
  const router = useRouter();
  const load = useLoad<Campaigns>('/api/app/admin/coupons/campaigns', { everyMs: 60_000 });
  const [state, setState] = useState<'all' | Lifecycle>('all');
  const [channel, setChannel] = useState('all');
  const [search, setSearch] = useState('');
  const all = load.data?.campaigns ?? [];
  const k = load.data?.kpis;
  const q = search.trim().toLowerCase();
  const rows = all.filter((c) => (state === 'all' || c.lifecycle === state) && (channel === 'all' || c.channel === channel) && `${c.name} ${c.codePrefix} ${c.description ?? ''}`.toLowerCase().includes(q));
  const some = all.length > 0;

  return (
    <ListScreen title="Coupon campaigns" load={load} rows={rows} footer={<Button title="New campaign" icon="add" onPress={() => router.push(NEW)} />}
      top={some && <>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={search} onChangeText={setSearch} placeholder="Search by name or code prefix" /></View>
        <Chips value={state} onChange={setState} items={(['all', 'active', 'paused', 'expired', 'draft'] as const).map((id) => ({ id, label: id === 'all' ? 'All' : LIFE[id].label, count: id === 'all' ? all.length : all.filter((c) => c.lifecycle === id).length }))} />
      </>}
      header={some && k ? <>
        <Tiles>
          <StatTile icon="sparkles" tone="success" label="Active campaigns" value={String(k.activeCount)} sub={`${all.length} total`} />
          <StatTile icon="ticket" label="Redemptions this month" value={String(k.redemptionsThisMonth)} sub="Across all campaigns" />
          <StatTile icon="cash" label="Revenue this month" value={money(k.revenueThisMonth)} sub="From campaign-driven orders" />
          <StatTile icon="trending-up" label="Avg conversion" value={rate(k.avgConversionRate)} sub="Redeemed / distributed" />
        </Tiles>
        {all.some((c) => c.channel !== all[0]!.channel) && <Pick label="Channel" value={channel} onChange={setChannel} options={[{ id: 'all', label: 'All channels' }, ...['DINE_IN_TO_ONLINE', 'ONLINE_TO_DINE_IN'].map((id) => ({ id, label: channelName(id) }))]} />}
      </> : null}
      empty={some ? <Empty icon="search" title="No matching campaigns" body="Try a different keyword or change the filters." />
        : <Empty icon="ticket-outline" title="No campaigns yet — try a 20% online code for your dine-in guests" body="Give guests at the table a code for their next online order: print the poster or write the code on the bill." />}
      render={(c) => <CampaignCard c={c} open={(pathname) => router.push({ pathname, params: { id: c.id } })} />} />
  );
}

function CampaignCard({ c, open }: { c: Campaign; open: (to: '/r/coupons/campaign' | '/r/coupons/poster' | '/r/coupons/report') => void }) {
  const used = c.offer?.redemptions ?? 0;
  const life = LIFE[c.lifecycle];
  const big = { flexGrow: 1, minHeight: 48 } as const;
  return (
    <Card>
      <Txt v="heading" translate="no">{c.name}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><Badge text={life.label} tone={life.tone} /><Badge text={channelName(c.channel)} /></View>
      {c.description ? <Txt v="small" color="muted" translate="no" numberOfLines={2}>{c.description}</Txt> : null}
      <Line label="Code" value={c.offer?.code ?? c.codePrefix} raw />
      <Line label="Discount" value={campaignOff(c)} />
      <Line label="Valid" value={period(c.validFrom, c.expiresAt)} />
      <Line label="Distributed" value={c.distributedCount.toLocaleString('en-IN')} />
      <Line label="Conversion" value={c.distributedCount > 0 ? rate(c.conversionRate) : '—'} />
      <Line label="Redeemed" value={c.maxUses ? `${used} of ${c.maxUses}` : `${used}, no limit`} />
      {c.maxUses ? <Bar part={used / c.maxUses} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button small kind="soft" icon="qr-code-outline" title="Poster" style={big} onPress={() => open('/r/coupons/poster')} />
        <Button small kind="soft" icon="bar-chart-outline" title="Report" style={big} onPress={() => open('/r/coupons/report')} />
        <Button small kind="outline" icon="create-outline" title="Edit" style={big} onPress={() => open('/r/coupons/campaign')} />
      </View>
    </Card>
  );
}
