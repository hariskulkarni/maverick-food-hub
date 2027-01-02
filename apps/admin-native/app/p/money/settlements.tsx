import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Fold, Heading, Line, MoneyList, Pick, useAct } from '@/components/platform-money';
import { readDay } from '@/components/platform/rules';
import { Badge, Button, Card, Chips, Empty, Field, Screen, Skeleton, Txt } from '@/components/ui';
import { collectedBy, heldBack, lineParts, readRupees, rupees, type SettlementReport } from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useExport } from '@/components/reports/export';
import { useLoad } from '@/lib/use-load';

interface Setup { restaurants: { id: string; name: string }[]; taxes: { tcsPct: number; tdsPct: number } }
const TABS = [{ id: 'sum', label: 'Statement' }, { id: 'lines', label: 'Orders' }, { id: 'taxes', label: 'Tax rates' }] as const;
const pct = (v: string) => { const n = readRupees(v); return n !== null && n <= 10 ? n : null; };

export default function Settlements() {
  const router = useRouter();
  const p = useLocalSearchParams<{ restaurantId?: string }>();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('sum');
  const [restaurantId, setRestaurantId] = useState(p.restaurantId ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [period, setPeriod] = useState('');
  const setup = useLoad<Setup>('/api/app/admin/money/restaurants');
  const query = `restaurantId=${encodeURIComponent(restaurantId)}${period}`;
  const report = useLoad<{ report: SettlementReport }>(restaurantId ? `/api/platform/settlements?${query}` : null);
  const files = useExport();
  const { act, busy, notice } = useAct(async () => { await Promise.all([setup.reload(), report.reload()]); });
  const [tcs, setTcs] = useState<string | null>(null);
  const [tds, setTds] = useState<string | null>(null);

  const d = report.data?.report;
  const s = d?.summary;
  const days = [from, to].map((v) => (v ? readDay(v) : ''));
  const badDay = (i: number) => (days[i] === null ? 'Write the day like 31/12/2026.' : null);
  const tcsText = tcs ?? String(setup.data?.taxes.tcsPct ?? ''), tdsText = tds ?? String(setup.data?.taxes.tdsPct ?? '');
  const rates = { tcsPct: pct(tcsText), tdsPct: pct(tdsText) };

  const choose = (
    <>
      <Pick label="Restaurant" value={restaurantId} onChange={setRestaurantId} items={setup.data?.restaurants ?? []} />
      <Fold title="Period" sub={d ? `${d.period.from} to ${d.period.to}` : 'The latest settlement period'}>
        <Field label="From day" value={from} onChangeText={setFrom} placeholder="31/12/2026" keyboardType="numbers-and-punctuation" error={badDay(0)} />
        <Field label="To day" value={to} onChangeText={setTo} placeholder="31/12/2026" keyboardType="numbers-and-punctuation" error={badDay(1)} hint="At most 366 days. Leave both empty for the latest period." />
        <Button kind="soft" title="Show this period" disabled={days.includes(null)} onPress={() => setPeriod(`${days[0] ? `&from=${days[0]}` : ''}${days[1] ? `&to=${days[1]}` : ''}`)} />
      </Fold>
      {report.loading && restaurantId ? <Skeleton /> : null}
      {report.error ? <Card tone="danger"><Txt>{report.error.message}</Txt><Button small kind="outline" title="Try again" onPress={() => void report.reload()} /></Card> : null}
    </>
  );

  return (
    <Screen title="Settlements" back load={setup} scroll={tab !== 'lines'} top={<Chips value={tab} onChange={setTab} items={[...TABS]} />}>
      {tab === 'lines' && (
        <MoneyList rows={(d?.lines ?? []).map((l) => ({ ...l, id: l.orderId }))} load={report} header={choose}
          empty={<Empty icon="receipt-outline" title={d ? 'No orders in this period' : 'Choose a restaurant'} />}>
          {(l) => (
            <Card onPress={() => router.push(`/p/orders/${l.orderId}`)} label={`${l.code}, ${rupees(l.payout)}`}>
              <Line label={l.code} value={rupees(l.payout)} strong raw />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Badge text={l.delivered ? 'Delivered' : 'Not delivered'} tone={l.delivered ? 'success' : 'neutral'} />
                {l.needsCheck && <Badge text="Check first" tone="warning" icon="alert" />}
                {l.cashPending && <Badge text="Cash not handed over" tone="warning" icon="cash" />}
              </View>
              <Txt v="small" color="muted">{`${l.date}, ${l.paymentMethod}`}</Txt>
              <Line label="Collected by" value={collectedBy(l)} />
              {lineParts(l).filter(([, v]) => v !== 0).map(([label, v]) => <Line key={label} label={label} value={rupees(v)} />)}
              {l.payoutHeld !== 0 && <Line label="Held back (H)" value={rupees(l.payoutHeld)} color="warning" />}
            </Card>
          )}
        </MoneyList>
      )}

      {tab === 'taxes' && (
        <>
          {notice}
          <Card tone="warning"><Txt>Check the rates with your accountant first. They apply to every settlement you open from now on, including past periods.</Txt></Card>
          <Field label="TCS in percent" value={tcsText} onChangeText={setTcs} keyboardType="decimal-pad" error={rates.tcsPct === null ? 'Enter 0 to 10.' : null} />
          <Field label="TDS in percent" value={tdsText} onChangeText={setTds} keyboardType="decimal-pad" error={rates.tdsPct === null ? 'Enter 0 to 10.' : null} />
          <Button title="Save the rates" busy={busy === 'taxes'} disabled={!!busy || rates.tcsPct === null || rates.tdsPct === null} onPress={() => void act({
            id: 'taxes', path: '/api/platform/settlements/settings', method: 'PATCH', json: rates, done: 'Saved.',
            ask: { title: 'Change the tax rates?', body: `TCS ${rates.tcsPct}% and TDS ${rates.tdsPct}% apply to the settlements of every restaurant, including past periods.`, yes: 'Save the rates' },
          })} />
        </>
      )}

      {tab === 'sum' && (
        <>
          {choose}
          {!restaurantId && <Empty icon="document-text-outline" title="Choose a restaurant" body="Then you see what it is owed for the period." />}
          {d && s && (
            <>
              <Card tone={s.netPayout < 0 ? 'warning' : 'success'}>
                <Txt>{s.netPayout < 0 ? 'The restaurant owes Flavrly' : 'Flavrly owes the restaurant'}</Txt>
                <Txt v="display" num>{rupees(Math.abs(s.netPayout))}</Txt>
                <Txt v="small" translate="no">{d.restaurant.name}</Txt>
                <Txt v="small">{`${d.period.from} to ${d.period.to}`}</Txt>
              </Card>
              <Txt color="muted">This is a statement, not a payment instruction. No money moves from here. A later refund changes the figures of a past period.</Txt>
              <Card>
                <Line label="Net order value" value={rupees(s.netOrderValue)} />
                <Line label="Deductions" value={rupees(s.netDeductions)} />
                <Line label="Paid by Flavrly" value={rupees(s.netAdditions)} />
                <Line label="Delivered orders" value={String(s.deliveredOrders)} />
                <Line label="Orders not delivered" value={String(s.cancelledOrders)} />
                <Line label="Commission" value={`${d.restaurant.commissionPct}%`} />
                <Line label="Settlement cycle" value={d.restaurant.settlementCycle} />
                <Line label="GSTIN" value={d.restaurant.gstin ?? '—'} raw />
                <Line label="PAN" value={d.restaurant.pan ?? '—'} raw />
              </Card>
              {s.directToMerchantOrders > 0 && (
                <Card>
                  <Heading>Collected by the restaurant</Heading>
                  <Line label={`${s.directToMerchantOrders} orders`} value={rupees(s.collectedByMerchant)} strong />
                  <Line label="Owed to Flavrly on single orders" value={rupees(s.commissionReceivable)} />
                  <Txt>The restaurant already has this money: cash, direct UPI or its own gateway. It is not in the settlement, so do not pay it out again.</Txt>
                </Card>
              )}
              {s.cashPendingOrders > 0 && (
                <Card tone="warning" onPress={() => router.push('/p/money/cod')} label="Open cash on delivery">
                  <Txt v="strong">{`${rupees(heldBack(d.lines.filter((l) => l.cashPending)))} is held back`}</Txt>
                  <Txt>{`Riders collected cash on ${s.cashPendingOrders} orders that is not reconciled yet. Press to open the cash records.`}</Txt>
                </Card>
              )}
              {s.needsCheckOrders > 0 && (
                <Card tone="warning" onPress={() => setTab('lines')} label="Show the orders">
                  <Txt v="strong">{`${s.needsCheckOrders} orders need an ownership check`}</Txt>
                  <Txt>We have no clear record of whose account collected these payments. Find each one in the gateway dashboard before you pay the restaurant.</Txt>
                  <Txt>{`${rupees(heldBack(d.lines.filter((l) => l.needsCheck)))} is held back from the settlement until then.`}</Txt>
                </Card>
              )}
              <Card>
                <Heading>How it adds up</Heading>
                {d.payoutBreakup.map((b, i) => (
                  <View key={`${b.sno}${i}`}>
                    <Line label={b.sno ? `${b.sno}. ${b.particular}` : b.particular} value={rupees(b.total)} strong={/^[A-FH]$/.test(b.sno)} />
                    <Txt v="small" color="muted">{`Delivered ${rupees(b.delivered)}, cancelled ${rupees(b.cancelled)}`}</Txt>
                  </View>
                ))}
              </Card>
              {d.discountsSummary.length > 0 && (
                <Card>
                  <Heading>Discounts</Heading>
                  {d.discountsSummary.map((x) => (
                    <View key={x.construct}>
                      <Line label={x.construct} value={rupees(x.discountGiven)} raw />
                      <Txt v="small" color="muted">{`${x.orders} orders, ${x.effectivePct.toFixed(1)}% of ${rupees(x.subtotal)}`}</Txt>
                    </View>
                  ))}
                </Card>
              )}
              <Card>
                <Heading>Tax</Heading>
                {d.tax.map((x) => <Line key={x.component} label={`${x.component} (${x.rate})`} value={rupees(x.total)} />)}
              </Card>
              <Button icon="download-outline" kind="soft" title="Excel file" busy={!!files.busy} onPress={() => void files.get(`/api/platform/settlements/export?${query}`, `flavrly-settlement_${d.period.from}_${d.period.to}.xlsx`)} />
            </>
          )}
        </>
      )}
      {files.sheet}
    </Screen>
  );
}
