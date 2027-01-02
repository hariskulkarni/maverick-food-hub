import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChoiceSheet } from '@/components/menu/parts';
import { big, Head, useSteps, Wrap } from '@/components/people/parts';
import { count, errorTone, ms, muteOf, MUTES, pct, slowTone, type Mute } from '@/components/system/rules';
import { Nothing, OBS, Speed, State, Tiles, Traffic, useWatch, useWatchActions, Watch, type Point } from '@/components/system/watch';
import { Badge, Button, Card, IconButton, Row, StatTile, Txt, type IconName } from '@/components/ui';
import { api } from '@/lib/api';
import { ago, dayClock } from '@/lib/format';
import { space } from '@/lib/theme';

interface Overview {
  score: number; status: 'HEALTHY' | 'DEGRADED' | 'CRITICAL'; series: Point[];
  kpis: { requests: number; rpm: number; errorRate: number; p50: number | null; p95: number | null; p99: number | null; unresolvedErrors: number; newErrorGroups1h: number; probesDown: number; stuckOrders: number };
}
interface Alert { id: string; rule: string; ruleKey: string; severity: string; state: string; title: string; detail: string | null; firstFiredAt: string; resolvedAt: string | null; acknowledgedAt: string | null; notifiedAt: string | null; notifyCount: number }
interface Alerts { firing: Alert[]; history: Alert[]; mutes: Mute[]; rules: { rule: string; label: string; condition: string }[] }

const MORE: { to: string; icon: IconName; title: string; sub: string }[] = [
  { to: 'errors', icon: 'bug', title: 'Errors', sub: 'Of the server, the browser and the rider app' },
  { to: 'business', icon: 'bag-handle', title: 'Orders, payments and riders', sub: 'Stuck orders, refunds, SOS and support' },
  { to: 'api', icon: 'speedometer', title: 'Requests and speed', sub: 'Each route, its errors and its time' },
  { to: 'jobs', icon: 'timer', title: 'Scheduled jobs', sub: 'What ran, what is late and what failed' },
  { to: 'notifications', icon: 'chatbox', title: 'Messages', sub: 'SMS, WhatsApp, email and why they failed' },
  { to: 'infra', icon: 'server', title: 'Server and database', sub: 'Checks, memory, disk and slow queries' },
  { to: 'security', icon: 'shield-half', title: 'Sign-ins and refusals', sub: 'Failed sign-ins, lockouts and emergency sign-ins' },
];

export default function Observability() {
  const router = useRouter();
  const load = useWatch<Overview>('overview?range={range}');
  const list = useWatch<Alerts>('alerts?range={range}');
  const { busy, run, toast } = useSteps(() => Promise.all([list.reload(), load.reload()]));
  const [muting, setMuting] = useState<{ key: string; title: string } | null>(null);
  const [more, setMore] = useState<'rules' | 'history' | null>(null);
  const d = load.data;
  const a = list.data;
  const both = { data: d ?? a, at: load.at, loading: load.loading || list.loading, error: load.error ?? list.error, refreshing: load.refreshing || list.refreshing, refresh: () => { load.refresh(); list.refresh(); } };

  const act = (key: string, call: () => Promise<unknown>, done: string) => void run(key, async () => { await call(); toast(done); });
  const check = () => act('check', () => api(`${OBS}/alerts`, { json: { action: 'evaluate' }, timeoutMs: 60_000 }), 'Every rule was checked');
  const mute = (key: string, minutes: number) => act(`mute-${key}`, () => api(`${OBS}/alerts/mutes`, { json: { key, minutes } }), 'Muted');
  const unmute = (key: string) => act(`mute-${key}`, () => api(`${OBS}/alerts/mutes?key=${encodeURIComponent(key)}`, { method: 'DELETE' }), 'Messages are on again');
  const go = (to: string) => () => router.push(`/p/system/observability/${to}` as never);
  useWatchActions([{ icon: 'pulse', label: 'Check every rule now', onPress: check }, { icon: 'bug', label: 'Errors', onPress: go('errors') }, { icon: 'git-compare', label: 'Rider matching', onPress: () => router.push('/p/fleet/dispatch') }]);

  const wrong = d ? [
    { show: errorTone(d.kpis.errorRate) !== 'success', label: 'Failed requests', value: pct(d.kpis.errorRate, 2), tone: errorTone(d.kpis.errorRate), to: 'api' },
    { show: slowTone(d.kpis.p95) === 'warning', label: 'Slow answers (P95)', value: ms(d.kpis.p95), tone: 'warning' as const, to: 'api' },
    { show: d.kpis.newErrorGroups1h > 0, label: 'New errors, 1 hour', value: count(d.kpis.newErrorGroups1h), tone: 'warning' as const, to: 'errors' },
    { show: d.kpis.probesDown > 0, label: 'Services down', value: count(d.kpis.probesDown), tone: 'danger' as const, to: 'infra' },
    { show: d.kpis.stuckOrders > 0, label: 'Stuck orders', value: count(d.kpis.stuckOrders), tone: 'warning' as const, to: 'business' },
  ].filter((x) => x.show) : [];

  return (
    <Watch title="What is wrong now" load={both}>
      {d && (
        <Card tone={d.status === 'HEALTHY' ? 'success' : d.status === 'DEGRADED' ? 'warning' : 'danger'}>
          <State status={d.status} label={d.status === 'DEGRADED' ? 'Some things need a look' : d.status === 'CRITICAL' ? 'Serious trouble' : undefined} />
          <Txt v="title" num>{`Health ${d.score} of 100`}</Txt>
          <Txt v="small" color="muted">Counted from failed and slow requests of the last 15 minutes, active alerts, services that are down and new errors.</Txt>
        </Card>
      )}
      {wrong.length > 0 && <Tiles>{wrong.map((w) => <StatTile key={w.label} label={w.label} value={w.value} icon="warning" tone={w.tone} onPress={go(w.to)} />)}</Tiles>}

      <Txt v="heading" accessibilityRole="header">{`Active alerts: ${a?.firing.length ?? '—'}`}</Txt>
      {!a && list.error ? <Txt color="danger">{list.error.message}</Txt> : null}
      {a?.firing.length === 0 && <Card tone="success"><Txt>No alert is active. The rules are checked every minute.</Txt></Card>}
      {a?.firing.map((x) => {
        const muted = muteOf(x, a.mutes);
        return (
          <Card key={x.id}>
            <Wrap><State status={x.severity} />{x.acknowledgedAt && <Badge text="Seen" tone="info" icon="checkmark" />}{muted && <Badge text="Muted" icon="notifications-off" />}</Wrap>
            <Txt v="strong" translate="no">{x.title}</Txt>
            {x.detail ? <Txt translate="no">{x.detail}</Txt> : null}
            <Txt v="small" color="muted">{`Since ${dayClock(x.firstFiredAt)}`}</Txt>
            <Txt v="small" color="muted">{x.notifiedAt ? `${x.notifyCount} messages sent, the last ${ago(x.notifiedAt)}` : 'No message sent yet'}</Txt>
            {x.acknowledgedAt && <Txt v="small" color="muted">{`Marked as seen ${ago(x.acknowledgedAt)}`}</Txt>}
            {muted && <Txt v="small" color="muted">{`Muted until ${dayClock(muted.until)}`}</Txt>}
            <Wrap>
              {x.acknowledgedAt
                ? <Button small style={big} kind="outline" icon="arrow-undo" title="Not seen after all" busy={busy === x.id} disabled={!!busy} onPress={() => act(x.id, () => api(`${OBS}/alerts/${x.id}`, { json: { action: 'unack' } }), 'Reminders are on again')} />
                : <Button small style={big} kind="soft" icon="checkmark" title="I have seen it" busy={busy === x.id} disabled={!!busy} onPress={() => act(x.id, () => api(`${OBS}/alerts/${x.id}`, { json: { action: 'ack' } }), 'Seen. No more reminders for it.')} />}
              {muted
                ? <Button small style={big} kind="outline" icon="notifications" title="Unmute" busy={busy === `mute-${muted.key}`} disabled={!!busy} onPress={() => unmute(muted.key)} />
                : <Button small style={big} kind="outline" icon="notifications-off" title="Mute" busy={busy === `mute-${x.ruleKey}`} disabled={!!busy} onPress={() => setMuting({ key: x.ruleKey, title: x.title })} />}
            </Wrap>
          </Card>
        );
      })}
      <Button kind="soft" icon="pulse" title="Check every rule now" busy={busy === 'check'} disabled={!!busy} onPress={check} />

      <Head>Details</Head>
      <Card style={{ paddingVertical: space.xs }}>{MORE.map((m) => <Row key={m.to} title={m.title} sub={m.sub} icon={m.icon} tone="primary" onPress={go(m.to)} />)}</Card>

      {d && (
        <>
          <Tiles>
            <StatTile label="Requests" value={count(d.kpis.requests)} sub={`${d.kpis.rpm} a minute`} onPress={go('api')} />
            <StatTile label="Failed requests" value={pct(d.kpis.errorRate, 2)} tone={errorTone(d.kpis.errorRate)} onPress={go('api')} />
            <StatTile label="P50" value={ms(d.kpis.p50)} sub="Half are faster" onPress={go('api')} />
            <StatTile label="P95" value={ms(d.kpis.p95)} sub="95 of 100 are faster" onPress={go('api')} />
            <StatTile label="P99" value={ms(d.kpis.p99)} sub="99 of 100 are faster" onPress={go('api')} />
            <StatTile label="Open errors" value={count(d.kpis.unresolvedErrors)} sub={`${d.kpis.newErrorGroups1h} new in 1 hour`} onPress={go('errors')} />
          </Tiles>
          <Traffic data={d.series} />
          <Speed data={d.series} />
        </>
      )}

      {a && (
        <>
          <Card>
            <Row title="Alert rules" sub={`${a.rules.length} rules, ${a.rules.filter((r) => a.mutes.some((m) => m.key === r.rule)).length} muted`} icon="options" onPress={() => setMore(more === 'rules' ? null : 'rules')} right={<Txt v="small" color="primary">{more === 'rules' ? 'Hide' : 'Show'}</Txt>} />
            {more === 'rules' && a.rules.map((r) => {
              const m = a.mutes.find((x) => x.key === r.rule);
              return (
                <View key={r.rule} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs }}>
                  <View style={{ flex: 1 }}>
                    <Txt v="strong">{r.label}</Txt>
                    <Txt v="small" color="muted">{r.condition}</Txt>
                    {m && <Txt v="small" color="warning">{`Muted until ${dayClock(m.until)}`}</Txt>}
                  </View>
                  <IconButton icon={m ? 'notifications-off' : 'notifications'} label={m ? `Unmute ${r.label}` : `Mute ${r.label}`} tone={m ? 'warning' : undefined} onPress={() => { if (!busy) { if (m) unmute(r.rule); else setMuting({ key: r.rule, title: r.label }); } }} />
                </View>
              );
            })}
            {more === 'rules' && <Txt v="small" color="muted">A new alert goes to every super admin by email, a serious one by SMS too. A reminder follows every hour until somebody has seen it. Muting stops the messages only, not the alert.</Txt>}
          </Card>
          <Card>
            <Row title="Earlier alerts" sub={`${a.history.length} in the chosen time`} icon="time" onPress={() => setMore(more === 'history' ? null : 'history')} right={<Txt v="small" color="primary">{more === 'history' ? 'Hide' : 'Show'}</Txt>} />
            {more === 'history' && a.history.length === 0 && <Nothing>No alerts in this time.</Nothing>}
            {more === 'history' && a.history.map((x) => (
              <View key={x.id} style={{ gap: 2, paddingVertical: space.sm }}>
                <State status={x.state === 'FIRING' ? x.severity : 'RESOLVED'} />
                <Txt translate="no">{x.title}</Txt>
                <Txt v="small" color="muted">{x.resolvedAt ? `${dayClock(x.firstFiredAt)} to ${dayClock(x.resolvedAt)}` : `Since ${dayClock(x.firstFiredAt)}, still active`}</Txt>
              </View>
            ))}
          </Card>
        </>
      )}
      <ChoiceSheet open={!!muting} title="Mute for how long?" value={null} options={MUTES.map((m) => ({ id: String(m.minutes), label: m.label }))} onClose={() => setMuting(null)}
        onChange={(v) => { const key = muting?.key; setMuting(null); if (key) mute(key, Number(v)); }} />
    </Watch>
  );
}
