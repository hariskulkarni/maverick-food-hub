import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Head, Wrap } from '@/components/people/parts';
import { Fact } from '@/components/riders/parts';
import { count, minutes, pct, stuckState } from '@/components/system/rules';
import { Chart, Nothing, State, Tiles, useWatch, useWatchActions, Watch } from '@/components/system/watch';
import { Badge, Button, Card, Row, StatTile, Txt } from '@/components/ui';
import { ago } from '@/lib/format';
import { space } from '@/lib/theme';

interface Answer {
  orders: { total: number; perMin: number; byStatus: Record<string, number>; series: { t: string; count: number }[] };
  payments: { provider: string; success: number; failed: number; pending: number; successRate: number | null }[];
  stuck: { key: string; label: string; thresholdMin: number; count: number; sample: { id: string; code: string; ageMin: number }[] }[];
  refunds: { pending: number; oldestPendingMin: number | null };
  reviews: { lastSyncAt: string | null; totalReviews: number; replyFailures24h: number };
  support: { open: Record<string, number>; urgentOpen: number; oldestOpenMin: number | null; riderTicketsOpen: number };
  riders: { online: number; offline: number; total: number; heartbeat: { fresh: number; stale: number; dead: number; none: number }; location: { fresh: number; stale: number } };
  sos: { open: number; oldestMin: number | null; alerts: { id: string; ageMin: number }[] };
  providers: { key: string; label: string; status: string; detail?: string; meta?: { lastWebhookAt?: string | null; webhookErrors24h?: number } }[];
}

export default function Business() {
  const router = useRouter();
  const load = useWatch<Answer>('business?range={range}');
  useWatchActions([{ icon: 'git-compare', label: 'Rider matching', onPress: () => router.push('/p/fleet/dispatch') }, { icon: 'map', label: 'Live map', onPress: () => router.push('/p/live') }]);
  const d = load.data;
  const stuck = d?.stuck.reduce((s, x) => s + x.count, 0) ?? 0;
  const open = d ? Object.values(d.support.open).reduce((s, n) => s + n, 0) : 0;
  return (
    <Watch title="Orders, payments and riders" load={load}>
      {d && (
        <>
          {d.sos.open > 0 && (
            <Card tone="danger">
              <Txt v="heading" color="danger">{`${d.sos.open} riders ask for help now`}</Txt>
              {d.sos.alerts.map((s) => <Txt key={s.id}>{`SOS ${minutes(s.ageMin)} ago`}</Txt>)}
              <Button kind="danger" icon="alert-circle" title="Help now" onPress={() => router.push('/p/live')} />
            </Card>
          )}
          <Tiles>
            <StatTile label="Orders" value={count(d.orders.total)} sub={`${d.orders.perMin} a minute`} icon="bag-handle" />
            <StatTile label="Stuck orders" value={count(stuck)} icon={stuck ? 'warning' : 'checkmark-circle'} tone={stuck ? 'warning' : 'success'} />
            <StatTile label="Refunds waiting" value={count(d.refunds.pending)} sub={d.refunds.oldestPendingMin === null ? undefined : `The oldest ${minutes(d.refunds.oldestPendingMin)}`} icon={d.refunds.pending ? 'warning' : 'checkmark-circle'} tone={d.refunds.pending ? 'warning' : 'success'} />
            <StatTile label="Riders online" value={`${d.riders.online} of ${d.riders.total}`} sub={`${d.riders.heartbeat.stale + d.riders.heartbeat.dead} phones are silent`} icon="bicycle" />
            <StatTile label="Open SOS" value={count(d.sos.open)} sub={d.sos.oldestMin === null ? undefined : `The oldest ${minutes(d.sos.oldestMin)}`} icon={d.sos.open ? 'alert-circle' : 'checkmark-circle'} tone={d.sos.open ? 'danger' : 'success'} />
            <StatTile label="Open support cases" value={count(open)} sub={`${d.support.urgentOpen} urgent, ${d.support.riderTicketsOpen} from riders`} icon="chatbubbles" tone={d.support.urgentOpen ? 'warning' : 'neutral'} />
          </Tiles>
          <Card>
            <Head>Stuck orders</Head>
            {d.stuck.map((s) => (
              <View key={s.key} style={{ gap: space.xs, paddingVertical: space.sm }}>
                <Txt v="strong">{s.label}</Txt>
                <Wrap><State status={stuckState(s.count)} label={`${s.count} orders`} /><Txt v="small" color="muted">{`Longer than ${s.thresholdMin} minutes`}</Txt></Wrap>
                {s.sample.map((o) => <Row key={o.id} raw title={o.code} right={<Txt v="small" color="warning" num>{minutes(o.ageMin)}</Txt>} onPress={() => router.push({ pathname: '/p/orders/[id]', params: { id: o.id } })} />)}
              </View>
            ))}
          </Card>
          <Chart title="Orders over time" times={d.orders.series.map((p) => p.t)} series={[{ label: 'Orders', values: d.orders.series.map((p) => p.count), tone: 'primary' }]} format={count} empty="No orders in this time." />
          {Object.keys(d.orders.byStatus).length > 0 && <Card><Head>Orders by state</Head><Wrap>{Object.entries(d.orders.byStatus).map(([s, n]) => <Badge key={s} text={`${s.toLowerCase().replace(/_/g, ' ')}: ${n}`} />)}</Wrap></Card>}
          <Card>
            <Head>Payments</Head>
            {d.payments.length === 0 && <Nothing>No payments in this time.</Nothing>}
            {d.payments.map((p) => (
              <View key={p.provider} style={{ gap: 2, paddingVertical: space.sm }}>
                <Txt v="strong" translate="no">{p.provider}</Txt>
                <Txt color={(p.successRate ?? 1) < 0.85 ? 'warning' : 'text'}>{`${pct(p.successRate, 0)} worked`}</Txt>
                <Txt v="small" color="muted">{`${count(p.success)} worked, ${count(p.failed)} failed, ${count(p.pending)} waiting`}</Txt>
              </View>
            ))}
            {d.providers.map((p) => (
              <View key={p.key} style={{ gap: 2, paddingVertical: space.sm }}>
                <Txt v="strong" translate="no">{p.label}</Txt>
                <State status={p.status} />
                {p.detail ? <Txt v="small" color="muted">{p.detail}</Txt> : null}
                {p.meta?.lastWebhookAt !== undefined && <Txt v="small" color="muted">{`${p.meta.lastWebhookAt ? `Last message from it ${ago(p.meta.lastWebhookAt)}` : 'No message from it yet'}, ${p.meta.webhookErrors24h ?? 0} errors in 24 hours`}</Txt>}
              </View>
            ))}
          </Card>
          <Card>
            <Head>Phones of online riders</Head>
            <Fact label="Heard in the last 2 minutes">{count(d.riders.heartbeat.fresh)}</Fact>
            <Fact label="Silent for 2 to 10 minutes">{count(d.riders.heartbeat.stale)}</Fact>
            <Fact label="Silent for longer">{count(d.riders.heartbeat.dead)}</Fact>
            <Fact label="Never heard">{count(d.riders.heartbeat.none)}</Fact>
            <Fact label="Place known, under 2 minutes old">{count(d.riders.location.fresh)}</Fact>
            <Fact label="Place old or not known">{count(d.riders.location.stale)}</Fact>
            <Fact label="Riders offline">{count(d.riders.offline)}</Fact>
          </Card>
          <Card>
            <Head>Support cases</Head>
            <Fact label="Open">{count(d.support.open.OPEN ?? 0)}</Fact>
            <Fact label="In progress">{count(d.support.open.IN_PROGRESS ?? 0)}</Fact>
            <Fact label="Urgent">{count(d.support.urgentOpen)}</Fact>
            <Fact label="The oldest waits">{minutes(d.support.oldestOpenMin)}</Fact>
          </Card>
          <Card>
            <Head>Google reviews</Head>
            <Fact label="Last fetched">{d.reviews.lastSyncAt ? ago(d.reviews.lastSyncAt) : 'Not yet'}</Fact>
            <Fact label="Reviews saved">{count(d.reviews.totalReviews)}</Fact>
            <Fact label="Replies that failed, 24 hours">{count(d.reviews.replyFailures24h)}</Fact>
          </Card>
          <Button kind="outline" icon="git-compare" title="How riders are matched" onPress={() => router.push('/p/fleet/dispatch')} />
        </>
      )}
    </Watch>
  );
}
