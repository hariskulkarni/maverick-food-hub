import { useState } from 'react';
import { View } from 'react-native';
import { Wrap } from '@/components/people/parts';
import { Fact } from '@/components/riders/parts';
import { count, minutes, ms, pct } from '@/components/system/rules';
import { Nothing, State, Tiles, useWatch, useWatchActions, Watch } from '@/components/system/watch';
import { Card, StatTile, Txt } from '@/components/ui';
import { ago, dayClock } from '@/lib/format';
import { space } from '@/lib/theme';

interface Run { id: string; status: string; trigger: string; startedAt: string; durationMs: number | null; httpStatus: number | null; summary: string | null; error: string | null }
interface Job { job: string; cron: string | null; periodMin: number | null; description: string; health: string; lastRunAt: string | null; lastStatus: string | null; consecutiveFailures: number; avgDurationMs: number | null; rangeRuns: number; rangeSuccessRate: number | null; runs: Run[] }
interface Answer { jobs: Job[]; queue: { byStatus: Record<string, number>; staleLocked: number } }
const bad = (j: Job) => j.health === 'OVERDUE' || j.health === 'FAILING';

export default function Jobs() {
  const load = useWatch<Answer>('jobs?range={range}');
  useWatchActions();
  const [open, setOpen] = useState<string | null>(null);
  const d = load.data;
  const wrong = d?.jobs.filter(bad).length ?? 0;
  return (
    <Watch title="Scheduled jobs" load={load}>
      {d && (
        <>
          <Tiles>
            <StatTile label="Late or failing" value={count(wrong)} icon={wrong ? 'warning' : 'checkmark-circle'} tone={wrong ? 'danger' : 'success'} />
            <StatTile label="Jobs with a schedule" value={count(d.jobs.filter((j) => j.cron).length)} />
            <StatTile label="Waiting in the queue" value={count(d.queue.byStatus.PENDING ?? 0)} sub={`${d.queue.byStatus.FAILED ?? 0} failed`} />
            <StatTile label="Hanging" value={count(d.queue.staleLocked)} sub="Started over 15 minutes ago" icon={d.queue.staleLocked ? 'warning' : 'checkmark-circle'} tone={d.queue.staleLocked ? 'warning' : 'success'} />
          </Tiles>
          {d.jobs.length === 0 && <Nothing>No jobs found.</Nothing>}
          {/* What is wrong comes first. */}
          {[...d.jobs].sort((a, b) => Number(bad(b)) - Number(bad(a))).map((j) => (
            <Card key={j.job} onPress={() => setOpen(open === j.job ? null : j.job)}>
              <Txt v="strong" translate="no">{j.job}</Txt>
              {j.description ? <Txt v="small" color="muted">{j.description}</Txt> : null}
              <Wrap><State status={j.health} /></Wrap>
              {j.consecutiveFailures > 1 && <Txt v="small" color="danger">{`Failed ${j.consecutiveFailures} times in a row`}</Txt>}
              <Txt v="small" color="muted">{j.lastRunAt ? `Last run ${ago(j.lastRunAt)}` : 'It has not run yet'}</Txt>
              {open === j.job && (
                <>
                  {j.cron && <Fact label="Schedule" raw>{j.cron}</Fact>}
                  {j.periodMin ? <Fact label="Runs every">{minutes(j.periodMin)}</Fact> : null}
                  <Fact label="Runs in this time">{count(j.rangeRuns)}</Fact>
                  <Fact label="Worked">{pct(j.rangeSuccessRate, 0)}</Fact>
                  <Fact label="Takes on average">{ms(j.avgDurationMs)}</Fact>
                  {j.runs.length === 0 && <Nothing>No runs recorded yet.</Nothing>}
                  {j.runs.map((r) => (
                    <View key={r.id} style={{ gap: 2, paddingVertical: space.sm }}>
                      <Wrap><State status={r.status} /><Txt v="small" color="muted">{dayClock(r.startedAt)}</Txt></Wrap>
                      <Txt v="small" color="muted" translate="no">{[ms(r.durationMs), r.trigger.toLowerCase(), r.httpStatus && `HTTP ${r.httpStatus}`].filter(Boolean).join(' · ')}</Txt>
                      {r.error ? <Txt v="small" color="danger" translate="no">{r.error}</Txt> : null}
                      {r.summary ? <Txt v="small" color="muted" translate="no">{r.summary}</Txt> : null}
                    </View>
                  ))}
                </>
              )}
            </Card>
          ))}
          <Txt v="small" color="muted">A job is late when its next run is overdue by a quarter of its time, and by at least 3 minutes.</Txt>
        </>
      )}
    </Watch>
  );
}
