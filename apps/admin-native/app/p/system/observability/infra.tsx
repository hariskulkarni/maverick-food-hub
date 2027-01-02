import { useState } from 'react';
import { View } from 'react-native';
import { Head, useSteps } from '@/components/people/parts';
import { Fact } from '@/components/riders/parts';
import { bytes, connectionTone, count, diskTone, lasted, ms, pct } from '@/components/system/rules';
import { Nothing, OBS, State, Tiles, useWatch, useWatchActions, Watch } from '@/components/system/watch';
import { Button, Card, StatTile, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { ago, day } from '@/lib/format';
import { space } from '@/lib/theme';

interface Lag { p50Ms: number; p99Ms: number; maxMs: number }
interface Answer {
  process: { pid: number; nodeVersion: string; uptimeSec: number; release: string | null; env: string; demoMode: boolean; memory: { rssMB: number; heapUsedMB: number; heapTotalMB: number; externalMB: number }; eventLoop: { lastMinute: Lag | null; sinceLastRoll: Lag | null } };
  db: {
    connections: { total: number; max: number; waiting: number } | null; sizeMB: number | null; cacheHitRatio: number | null; growthSince: string | null;
    longestQueries: { pid: number; state: string; seconds: number; wait: string | null; query: string }[];
    tables: { name: string; sizeMB: number; liveRows: number; deadPct: number; lastVacuumAt: string | null; growthMB: number | null }[];
    statements: { available: boolean; note: string | null; rows: { query: string; calls: number; meanMs: number; totalMs: number }[] };
  };
  disk: { totalGB: number; freeGB: number; freePct: number } | null;
  cache: { health: { backend: string; status: string; latencyMs: number }; metrics: { hits: number; misses: number; hitRate: number; errors: number } } | null;
  probes: { target: string; label: string; status: string; latencyMs: number | null; detail: string | null; consecutiveFailures: number; checkedAt: string }[];
  dependencies: { key: string; label: string; configured: boolean; detail: string; lastSuccessAt: string | null; lastFailureAt: string | null }[];
}
const MB = 1024 * 1024;
const Code = ({ children }: { children: string }) => <Txt v="small" translate="no" selectable style={{ fontFamily: 'monospace' }}>{children}</Txt>;

export default function Infra() {
  const load = useWatch<Answer>('infra');
  const { busy, run, toast } = useSteps(load.reload);
  const [more, setMore] = useState(false);
  const check = () => void run('checks', async () => { await api(`${OBS}/run-checks`, { json: {}, timeoutMs: 60_000 }); toast('Every service was checked'); });
  useWatchActions([{ icon: 'pulse', label: 'Check every service now', onPress: check }]);
  const d = load.data;
  const conn = d?.db.connections;
  const lag = d && (d.process.eventLoop.lastMinute ?? d.process.eventLoop.sinceLastRoll);
  const fine = (p: Answer['probes'][number]) => p.status === 'UP' || p.status === 'OK';
  const m = d?.process.memory;
  return (
    <Watch title="Server and database" load={load} ranged={false} footer={<Button icon="pulse" title="Check every service now" busy={busy === 'checks'} onPress={check} />}>
      {d && m && (
        <>
          <Card>
            <Head>Services</Head>
            {d.probes.length === 0 && <Nothing>Nothing was checked yet.</Nothing>}
            {[...d.probes].sort((a, b) => Number(fine(a)) - Number(fine(b))).map((p) => (
              <View key={p.target} style={{ gap: 2, paddingVertical: space.sm }}>
                <Txt v="strong" translate="no">{p.label}</Txt>
                <State status={p.status} />
                {p.detail ? <Txt v="small" color="muted" translate="no">{p.detail}</Txt> : null}
                <Txt v="small" color="muted">{p.latencyMs === null ? `Checked ${ago(p.checkedAt)}` : `${p.latencyMs} ms, checked ${ago(p.checkedAt)}`}</Txt>
                {p.consecutiveFailures > 0 && <Txt v="small" color="danger">{`Failed ${p.consecutiveFailures} times in a row`}</Txt>}
              </View>
            ))}
          </Card>
          <Tiles>
            <StatTile label="Free disk space" value={d.disk ? `${d.disk.freePct}%` : '—'} sub={d.disk ? `${d.disk.freeGB} of ${d.disk.totalGB} GB` : 'Not known'} icon="server" tone={diskTone(d.disk?.freePct)} />
            <StatTile label="Database connections" value={conn ? `${conn.total} of ${conn.max}` : '—'} sub={conn ? `${conn.waiting} wait for another` : 'Not known'} icon="git-network" tone={connectionTone(conn ? conn.total / conn.max : null)} />
            <StatTile label="Database size" value={d.db.sizeMB === null ? '—' : bytes(d.db.sizeMB * MB)} sub={`${pct(d.db.cacheHitRatio)} read from memory`} />
            <StatTile label="Memory" value={bytes(m.rssMB * MB)} sub={`${m.heapUsedMB} of ${m.heapTotalMB} MB in use`} tone={m.rssMB > 900 ? 'warning' : 'neutral'} icon="hardware-chip" />
            <StatTile label="Server delay" value={lag ? `${lag.p99Ms} ms` : '—'} sub={lag ? `P50 ${lag.p50Ms} ms, most ${lag.maxMs} ms` : 'Not measured yet'} tone={lag && lag.p99Ms > 200 ? 'warning' : 'neutral'} icon="time" />
            <StatTile label="Website running" value={lasted(d.process.uptimeSec)} sub={[d.process.release, d.process.nodeVersion].filter(Boolean).join(' · ')} />
          </Tiles>
          <Card>
            <Head>Services of other companies</Head>
            {d.dependencies.map((x) => (
              <View key={x.key} style={{ gap: 2, paddingVertical: space.sm }}>
                <Txt v="strong" translate="no">{x.label}</Txt>
                <State status={x.configured ? 'UP' : 'DEGRADED'} label={x.configured ? 'Set up' : 'Not set up'} />
                <Txt v="small" color="muted" translate="no">{x.detail}</Txt>
                {x.lastSuccessAt && <Txt v="small" color="muted">{`Last worked ${ago(x.lastSuccessAt)}`}</Txt>}
                {x.lastFailureAt && <Txt v="small" color="danger">{`Last failed ${ago(x.lastFailureAt)}`}</Txt>}
              </View>
            ))}
          </Card>
          <Card>
            <Head>Fast memory (cache)</Head>
            {d.cache ? (
              <>
                <State status={d.cache.health.status} />
                <Fact label="Kind" raw>{d.cache.health.backend}</Fact>
                <Fact label="Answers in">{ms(d.cache.health.latencyMs)}</Fact>
                <Fact label="Found in it">{`${pct(d.cache.metrics.hitRate)} (${count(d.cache.metrics.hits)} of ${count(d.cache.metrics.hits + d.cache.metrics.misses)})`}</Fact>
                <Fact label="Errors">{count(d.cache.metrics.errors)}</Fact>
              </>
            ) : <Nothing>Not known.</Nothing>}
            <Head>Program</Head>
            <Fact label="Mode" raw>{`${d.process.env}${d.process.demoMode ? ' (demo)' : ''}`}</Fact>
            <Fact label="Process" raw>{String(d.process.pid)}</Fact>
            <Fact label="Other memory">{`${m.externalMB} MB`}</Fact>
          </Card>
          <Card>
            <Head>Longest queries now</Head>
            {d.db.longestQueries.length === 0 && <Nothing>No query is running.</Nothing>}
            {d.db.longestQueries.map((q) => (
              <View key={q.pid} style={{ gap: 2, paddingVertical: space.sm }}>
                <Txt v="strong" num color={q.seconds > 30 ? 'danger' : q.seconds > 5 ? 'warning' : 'text'}>{`${q.seconds} seconds`}</Txt>
                <Txt v="small" color="muted" translate="no">{[q.state, q.wait, `pid ${q.pid}`].filter(Boolean).join(' · ')}</Txt>
                <Code>{q.query}</Code>
              </View>
            ))}
          </Card>
          <Button kind="outline" title={more ? 'Hide tables and slow queries' : 'Show tables and slow queries'} onPress={() => setMore(!more)} />
          {more && (
            <>
              <Card>
                <Head>Slow queries</Head>
                {!d.db.statements.available && <Txt color="muted" translate="no">{d.db.statements.note}</Txt>}
                {d.db.statements.available && d.db.statements.rows.length === 0 && <Nothing>None recorded yet.</Nothing>}
                {d.db.statements.rows.map((r, i) => (
                  <View key={i} style={{ gap: 2, paddingVertical: space.sm }}>
                    <Txt v="strong" num>{`${r.meanMs} ms on average`}</Txt>
                    <Txt v="small" color="muted">{`${count(r.calls)} times, ${count(r.totalMs)} ms in all`}</Txt>
                    <Code>{r.query}</Code>
                  </View>
                ))}
              </Card>
              <Card>
                <Head>Largest tables</Head>
                {d.db.growthSince && <Txt v="small" color="muted">{`Growth since ${day(d.db.growthSince)}`}</Txt>}
                {d.db.tables.map((t) => (
                  <View key={t.name} style={{ gap: 2, paddingVertical: space.sm }}>
                    <Fact label={t.name}>{`${t.sizeMB} MB`}</Fact>
                    <Txt v="small" color="muted">{`${count(t.liveRows)} rows, growth ${t.growthMB === null ? '—' : `${t.growthMB > 0 ? '+' : ''}${t.growthMB} MB`}`}</Txt>
                    <Txt v="small" color={t.deadPct >= 20 ? 'warning' : 'muted'}>{t.lastVacuumAt ? `${t.deadPct}% dead rows, cleaned ${ago(t.lastVacuumAt)}` : `${t.deadPct}% dead rows, never cleaned`}</Txt>
                  </View>
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </Watch>
  );
}
