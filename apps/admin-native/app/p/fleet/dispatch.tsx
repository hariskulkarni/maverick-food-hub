import { useState } from 'react';
import { View } from 'react-native';
import { Tiles, useRun, useTableFile } from '@/components/fleet/parts';
import { NumberCard } from '@/components/fleet/settings';
import { Note, Pick } from '@/components/menu/parts';
import { useKept } from '@/components/platform/hooks';
import { Fact } from '@/components/riders/parts';
import { useQuickActions } from '@/components/shell';
import { Button, Card, Field, Row, Screen, Sheet, StatTile, Tap, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { day, dayClock } from '@/lib/format';
import { dateFromTyped, dateToTyped } from '@/lib/map-core';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Pct { p50: number | null; p90: number | null }
interface Kpi {
  orders: number; delivered: number; assignmentLatencyMin: Pct; riderWaitAtRestaurantMin: Pct & { fromArrivalShare: number | null }; foodWaitingForRiderMin: Pct;
  prepError: { maeMin: number | null; biasMin: number | null; samples: number }; onTimePct: number | null; readyTapRatePct: number | null; batchRatePct: number | null;
}
interface Zone { h3Cell: string; lat: number | null; lng: number | null; openOrders: number; idleRiders: number; busyRiders: number; gap: number }
interface Insights {
  summary: Kpi; inviteAcceptance: { accepted: number; declined: number; expired: number; ratePct: number | null }; ordersPerRiderHour: { value: number | null; riderHours: number };
  unassignedOver5MinLive: number; daily: (Kpi & { day: string })[]; restaurants: (Kpi & { restaurantId: string; name: string })[]; zones: { bucketAt: string | null; latest: Zone[] };
}
interface Choices { range: { from: string; to: string }; restaurants: { id: string; name: string }[]; cities: string[] }
interface Filters { from: string; to: string; restaurantId: string; city: string }
const min = (v: number | null) => (v === null ? '—' : `${v} min`);
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

const MEASURES = {
  orders: { label: 'Orders', of: (k: Kpi) => k.orders, text: (v: number) => String(v) },
  assign: { label: 'Time to find a rider', of: (k: Kpi) => k.assignmentLatencyMin.p50, text: (v: number) => `${v} min` },
  riderWait: { label: 'Rider waits at the restaurant', of: (k: Kpi) => k.riderWaitAtRestaurantMin.p50, text: (v: number) => `${v} min` },
  foodWait: { label: 'Food waits for the rider', of: (k: Kpi) => k.foodWaitingForRiderMin.p50, text: (v: number) => `${v} min` },
  onTime: { label: 'On time', of: (k: Kpi) => k.onTimePct, text: (v: number) => `${v}%` },
} as const;
type Measure = keyof typeof MEASURES;

export default function Dispatch() {
  const choices = useLoad<Choices>('/api/app/admin/fleet/dispatch');
  const [chosen, setChosen] = useState<Filters | null>(null);
  const f = chosen ?? (choices.data ? { ...choices.data.range, restaurantId: '', city: '' } : null);
  const query = f ? new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString() : '';
  const load = useKept(useLoad<Insights>(f ? `/api/platform/dispatch-insights?${query}` : null, { everyMs: 60_000 }));
  const files = useTableFile();
  const { busy, run } = useRun();
  const [sheet, setSheet] = useState<'filter' | 'file' | null>(null);
  const [measure, setMeasure] = useState<Measure>('orders');
  const [detail, setDetail] = useState<{ name: string; raw: boolean; k: Kpi } | null>(null);
  useQuickActions([{ icon: 'funnel', label: 'Choose days and restaurant', onPress: () => setSheet('filter') }, { icon: 'download', label: 'Download the numbers', onPress: () => setSheet('file') }]);

  const d = load.data;
  const s = d?.summary;
  const restaurant = choices.data?.restaurants.find((r) => r.id === f?.restaurantId)?.name;
  const snapshot = async () => {
    await run('zones', async () => { await api('/api/platform/jobs/zone-snapshot/run', { method: 'POST' }); return 'Counted again'; });
    void load.reload();
  };
  return (
    <Screen back title="How dispatch works" load={f ? load : choices}>
      {f && (
        <Card onPress={() => setSheet('filter')} label="Choose days and restaurant">
          <Txt v="strong">{`From ${day(f.from)} to ${day(f.to)}`}</Txt>
          {restaurant ? <Txt v="small" translate="no">{restaurant}</Txt> : <Txt v="small" color="muted">All restaurants</Txt>}
          {f.city ? <Txt v="small" translate="no">{f.city}</Txt> : null}
        </Card>
      )}
      {d && s && (
        <>
          <Txt v="small" color="muted">Delivery orders of these days. Half of the orders were faster than the large number, and 1 of 10 was slower than the small one.</Txt>
          <Tiles>
            <StatTile label="Waiting over 5 min for a rider, now" value={String(d.unassignedOver5MinLive)} icon="alert-circle" tone={d.unassignedOver5MinLive ? 'warning' : 'success'} />
            <StatTile label="Time to find a rider" value={min(s.assignmentLatencyMin.p50)} sub={`Slowest: ${min(s.assignmentLatencyMin.p90)}`} icon="timer" />
            <StatTile label="Invitations accepted" value={pct(d.inviteAcceptance.ratePct)} sub={`${d.inviteAcceptance.accepted} of ${d.inviteAcceptance.accepted + d.inviteAcceptance.declined + d.inviteAcceptance.expired}`} icon="send" />
            <StatTile label="Rider waits at the restaurant" value={min(s.riderWaitAtRestaurantMin.p50)} sub={`Slowest: ${min(s.riderWaitAtRestaurantMin.p90)}`} icon="bicycle" />
            <StatTile label="Food waits for the rider" value={min(s.foodWaitingForRiderMin.p50)} sub={`Slowest: ${min(s.foodWaitingForRiderMin.p90)}`} icon="restaurant" />
            <StatTile label="Cooking time guessed wrong by" value={min(s.prepError.maeMin)} sub={`${s.prepError.samples} orders`} icon="hourglass" />
            <StatTile label="On time" value={pct(s.onTimePct)} sub={`${s.delivered} of ${s.orders} delivered`} icon="checkmark-done" tone="success" />
            <StatTile label="Orders for each rider hour" value={d.ordersPerRiderHour.value === null ? '—' : String(d.ordersPerRiderHour.value)} sub={`${d.ordersPerRiderHour.riderHours} rider hours`} icon="speedometer" />
          </Tiles>
          {f && (f.restaurantId || f.city) ? <Txt v="small" color="muted">Rider hours are those of all riders. Delivered orders follow your choice.</Txt> : null}
          <Card onPress={() => setDetail({ name: 'All these days', raw: false, k: s })} label="All numbers of these days"><Row icon="list" title="All numbers of these days" /></Card>

          <Pick<Measure> label="Compare" value={measure} options={(Object.keys(MEASURES) as Measure[]).map((id) => ({ id, label: MEASURES[id].label }))} onChange={setMeasure} />
          <Bars title="By day" measure={measure} rows={d.daily.map((x) => ({ key: x.day, name: day(x.day), raw: false, k: x }))} onOpen={setDetail} />
          {d.restaurants.length > 0 && <Bars title="By restaurant" measure={measure} rows={d.restaurants.map((x) => ({ key: x.restaurantId, name: x.name, raw: true, k: x }))} onOpen={setDetail} />}
          <Zones zones={d.zones} busy={busy === 'zones'} onCount={() => void snapshot()} />
        </>
      )}
      <Invitations />
      {sheet === 'filter' && f && <FilterSheet f={f} choices={choices.data!} onClose={() => setSheet(null)} onPick={(v) => { setChosen(v); setSheet(null); }} />}
      <Sheet open={sheet === 'file'} onClose={() => setSheet(null)} title="Download the numbers">
        <Txt color="muted">One line for each day, for the days and the restaurant you chose.</Txt>
        {(['xlsx', 'csv'] as const).map((x) => <Row key={x} icon="document-outline" title={x === 'xlsx' ? 'Excel file' : 'CSV file'} onPress={() => { setSheet(null); void files.get(`/api/platform/dispatch-insights?${query}&format=${x}`, `flavrly-dispatch-insights-${f?.from}-to-${f?.to}.${x}`); }} />)}
      </Sheet>
      <Sheet open={!!detail} onClose={() => setDetail(null)} title="All numbers">
        {detail && (
          <>
            <Txt v="strong" translate={detail.raw ? 'no' : undefined}>{detail.name}</Txt>
            <Fact label="Orders">{String(detail.k.orders)}</Fact>
            <Fact label="Delivered">{String(detail.k.delivered)}</Fact>
            <Pair label="Time to find a rider" v={detail.k.assignmentLatencyMin} />
            <Pair label="Rider waits at the restaurant" v={detail.k.riderWaitAtRestaurantMin} />
            <Fact label="Wait counted from the arrival button">{pct(detail.k.riderWaitAtRestaurantMin.fromArrivalShare)}</Fact>
            <Pair label="Food waits for the rider" v={detail.k.foodWaitingForRiderMin} />
            <Fact label="Cooking time guessed wrong by">{min(detail.k.prepError.maeMin)}</Fact>
            <Fact label="Cooking later than guessed by">{min(detail.k.prepError.biasMin)}</Fact>
            <Fact label="On time">{pct(detail.k.onTimePct)}</Fact>
            <Fact label="Kitchen pressed Food ready">{pct(detail.k.readyTapRatePct)}</Fact>
            <Fact label="Two or more orders together">{pct(detail.k.batchRatePct)}</Fact>
          </>
        )}
      </Sheet>
      {files.sheet}
    </Screen>
  );
}
const Pair = ({ label, v }: { label: string; v: Pct }) => <><Fact label={label}>{min(v.p50)}</Fact><Fact label="Slowest 1 of 10">{min(v.p90)}</Fact></>;

const FEW = 14;
/** One bar for each day or restaurant; the number stands beside it. */
function Bars({ title, rows, measure, onOpen }: { title: string; measure: Measure; rows: { key: string; name: string; raw: boolean; k: Kpi }[]; onOpen: (d: { name: string; raw: boolean; k: Kpi }) => void }) {
  const { c } = useTheme();
  const [all, setAll] = useState(false);
  const m = MEASURES[measure];
  const top = Math.max(1, ...rows.map((r) => m.of(r.k) ?? 0));
  return (
    <Card>
      <Txt v="heading" accessibilityRole="header">{title}</Txt>
      <Txt v="small" color="muted">{m.label}</Txt>
      {!rows.length && <Txt color="muted">No delivery orders on these days.</Txt>}
      {rows.slice(0, all ? undefined : FEW).map((r) => {
        const v = m.of(r.k);
        return (
          <Tap key={r.key} onPress={() => onOpen(r)} accessibilityLabel={`${r.name}: ${v === null ? '—' : m.text(v)}`} accessibilityHint="Opens all numbers" style={{ minHeight: TOUCH, justifyContent: 'center', gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
              <Txt v="small" translate={r.raw ? 'no' : undefined} style={{ flex: 1 }}>{r.name}</Txt>
              <Txt v="small" num>{v === null ? '—' : m.text(v)}</Txt>
            </View>
            <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.sunken }}><View style={{ width: `${((v ?? 0) / top) * 100}%`, height: 8, borderRadius: radius.pill, backgroundColor: c.primary }} /></View>
          </Tap>
        );
      })}
      {rows.length > FEW && !all && <Button kind="plain" title={`Show all ${rows.length}`} onPress={() => setAll(true)} />}
    </Card>
  );
}

function Zones({ zones, busy, onCount }: { zones: Insights['zones']; busy: boolean; onCount: () => void }) {
  return (
    <Card>
      <Txt v="heading" accessibilityRole="header">Orders and riders by area</Txt>
      <Txt v="small" color="muted">{zones.bucketAt ? `Counted at ${dayClock(zones.bucketAt)}` : 'Not counted yet.'}</Txt>
      <Button kind="soft" icon="refresh" title="Count now" busy={busy} onPress={onCount} />
      {zones.latest.map((z) => (
        <View key={z.h3Cell} style={{ gap: 2, paddingVertical: space.sm }}>
          <Txt v="strong" num translate={z.lat === null ? undefined : 'no'}>{z.lat === null || z.lng === null ? 'Riders without a position' : `${z.lat.toFixed(3)}, ${z.lng.toFixed(3)}`}</Txt>
          <Txt v="small" color="muted">{`${z.openOrders} open orders, ${z.idleRiders} free riders, ${z.busyRiders} busy riders`}</Txt>
          <Txt v="small" color={z.gap > 0 ? 'danger' : 'success'}>{z.gap > 0 ? `${z.gap} riders too few` : z.gap < 0 ? `${-z.gap} riders to spare` : 'Enough riders'}</Txt>
        </View>
      ))}
    </Card>
  );
}

function FilterSheet({ f, choices, onPick, onClose }: { f: Filters; choices: Choices; onPick: (f: Filters) => void; onClose: () => void }) {
  const [from, setFrom] = useState(dateToTyped(f.from));
  const [to, setTo] = useState(dateToTyped(f.to));
  const [restaurantId, setRestaurant] = useState(f.restaurantId);
  const [city, setCity] = useState(f.city);
  const a = dateFromTyped(from), b = dateFromTyped(to);
  const bad = 'Enter the date as day, month, year. Example: 31/01/2027';
  const days = a && b ? (Date.parse(b) - Date.parse(a)) / 86_400_000 + 1 : 0;
  const wrong = a && b ? (days < 1 ? 'The last day is before the first.' : days > 92 ? 'At most 92 days at a time.' : null) : null;
  return (
    <Sheet open onClose={onClose} title="Choose days and restaurant">
      <Field label="From" value={from} onChangeText={setFrom} error={a ? null : bad} keyboardType="numbers-and-punctuation" maxLength={10} />
      <Field label="To" value={to} onChangeText={setTo} error={b ? wrong : bad} keyboardType="numbers-and-punctuation" maxLength={10} />
      <Pick label="Restaurant" value={restaurantId} options={[{ id: '', label: 'All restaurants' }, ...choices.restaurants.map((r) => ({ id: r.id, label: r.name, raw: true }))]} onChange={setRestaurant} />
      <Pick label="City" value={city} options={[{ id: '', label: 'All cities' }, ...choices.cities.map((c) => ({ id: c, label: c, raw: true }))]} onChange={setCity} />
      <Button title="Show" disabled={!a || !b || !!wrong} onPress={() => onPick({ from: a!, to: b!, restaurantId, city })} />
    </Sheet>
  );
}

type Jit = { enabled: boolean } & Record<'bufferMin' | 'roadFactor' | 'speedKph' | 'rangeKm' | 'promiseSlaMin', number>;
interface JitAnswer { jit: Jit; bounds: Record<Exclude<keyof Jit, 'enabled'>, [number, number]> }
const JIT: [Exclude<keyof Jit, 'enabled'>, string][] = [['bufferMin', 'Extra minutes'], ['roadFactor', 'Road longer than a straight line (times)'], ['speedKph', 'Speed of a rider (km/h)'], ['rangeKm', 'Riders within (km)'], ['promiseSlaMin', 'Promised time (minutes)']];

/** When riders are invited: a setting for the whole platform. */
function Invitations() {
  const load = useLoad<JitAnswer>('/api/platform/dispatch-settings');
  const { ask } = useFeedback();
  const { busy, run } = useRun();
  const d = load.data;
  const save = (json: Partial<Jit>) => run('jit', async () => { const { jit } = await api<{ jit: Jit }>('/api/platform/dispatch-settings', { method: 'PUT', json }); load.mutate((x) => ({ ...x, jit })); return 'Saved'; });
  const turn = async (enabled: boolean) => {
    const yes = await ask({ title: enabled ? 'Invite riders before the food is ready?' : 'Invite riders only when the food is ready?', body: 'This changes every restaurant at once.', yes: enabled ? 'Turn on' : 'Turn off' });
    if (yes !== null) await save({ enabled });
  };
  if (!d) return load.error ? <Note>{`The times for inviting riders did not load. ${load.error.message}`}</Note> : null;
  return (
    <NumberCard key={JSON.stringify(d.jit)} title="When riders are invited" busy={!!busy} disabled={!!busy} onSave={(v) => void save(v)}
      fields={JIT.map(([key, label]) => ({ key, label, value: d.jit[key], min: d.bounds[key][0], max: d.bounds[key][1] }))}>
      <Toggle title="Before the food is ready" sub={d.jit.enabled ? 'A rider arrives when the food is ready.' : 'Riders are invited when the kitchen presses Food ready.'} value={d.jit.enabled} disabled={!!busy} onChange={(v) => void turn(v)} />
      <Txt v="small" color="muted">The invitation goes out so early that the nearest free rider arrives with the food. When the kitchen presses Food ready, it always goes out at once.</Txt>
    </NumberCard>
  );
}
