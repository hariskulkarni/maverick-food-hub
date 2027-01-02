import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Bar } from '@/components/guests/parts';
import { Button, Card, IconButton, Screen, StatTile, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { day, dayClock } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Insights {
  periodDays: number; totals: { reviews: number; average: number | null; replyRate: number | null; medianReplyHours: number | null; overdue: number };
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>; weekly: { week: string; count: number; average: number | null }[];
  dishes: { name: string; mentions: number; positivePct: number }[]; issues: { key: string; label: string; count: number }[]; staffMentions: { name: string; mentions: number }[];
  analysis: { analyzed: number; method: 'llm' | 'keyword' | 'mixed' | 'none' }; google: { average: number | null; total: number | null } | null; computedAt: string;
}
const METHOD = {
  llm: 'Topics were found with your AI key.', keyword: 'Topics were found by keywords. An AI key in the review settings finds more.',
  mixed: 'Topics were found with your AI key, and by keywords where the AI did not answer.', none: 'No reviews analysed yet.',
} as const;

export default function ReviewInsights() {
  const router = useRouter();
  const { toast } = useFeedback();
  const load = useLoad<Insights>('/api/admin/reviews/insights', { everyMs: 60_000 });
  const [busy, setBusy] = useState(false);
  const d = load.data;
  async function again() {
    setBusy(true);
    try { const fresh = await api<Insights>('/api/admin/reviews/insights?refresh=1', { timeoutMs: 60_000 }); load.mutate(() => fresh); toast('Counted again'); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }
  const total = d ? Object.values(d.distribution).reduce((a, b) => a + b, 0) : 0;
  const week = Math.max(1, ...(d?.weekly ?? []).map((w) => w.count));
  const issue = Math.max(1, ...(d?.issues ?? []).map((i) => i.count));
  const fixed = (n: number | null | undefined) => n?.toFixed(1) ?? '—';
  return (
    <Screen title="Review insights" sub={d ? `Last ${d.periodDays} days` : undefined} back load={load} right={<IconButton icon="refresh" label="Count again" onPress={() => { if (!busy) void again(); }} />}>
      {d && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <StatTile icon="star" tone="warning" label="Average rating" value={fixed(d.totals.average)} sub={d.google?.average != null ? `On Google: ${fixed(d.google.average)} from ${d.google.total ?? '?'} reviews` : undefined} />
            <StatTile icon="chatbox-ellipses" label="Reviews" value={String(d.totals.reviews)} />
            <StatTile icon="arrow-undo" label="Answered" value={d.totals.replyRate === null ? '—' : `${d.totals.replyRate}%`} sub={d.totals.medianReplyHours === null ? 'No replies yet' : `Usually after ${d.totals.medianReplyHours} h`} />
            <StatTile icon="time" tone={d.totals.overdue ? 'danger' : 'success'} label="Overdue replies" value={String(d.totals.overdue)} sub={d.totals.overdue ? undefined : 'Nothing overdue'} onPress={d.totals.overdue ? () => router.push({ pathname: '/r/guests/reviews', params: { overdue: '1' } }) : undefined} />
          </View>
          {d.totals.overdue > 0 && <Button icon="chatbox-ellipses-outline" title="Reply to overdue reviews" onPress={() => router.push({ pathname: '/r/guests/reviews', params: { overdue: '1' } })} />}
          <Card>
            <Txt v="heading">Stars</Txt>
            {(['5', '4', '3', '2', '1'] as const).map((k) => <Bar key={k} name={`${k} ★`} value={String(d.distribution[k])} part={total ? d.distribution[k] / total : 0} tone="warning" />)}
          </Card>
          <Card>
            <Txt v="heading">Week by week</Txt>
            {d.weekly.length === 0 && <Txt color="muted">No reviews in this time.</Txt>}
            {d.weekly.map((w) => <Bar key={w.week} name={day(w.week)} value={`${w.count}, ${fixed(w.average)} ★`} part={w.count / week} />)}
          </Card>
          <Card>
            <Txt v="heading">Dishes guests mention</Txt>
            {d.dishes.length === 0 && <Txt color="muted">No dish of your menu was mentioned yet.</Txt>}
            {d.dishes.map((x) => <Bar key={x.name} raw name={x.name} value={`${x.mentions} times, ${x.positivePct}% positive`} part={x.positivePct / 100} tone={x.positivePct >= 60 ? 'success' : x.positivePct >= 40 ? 'warning' : 'danger'} />)}
          </Card>
          <Card>
            <Txt v="heading">What goes wrong again and again</Txt>
            {d.issues.length === 0 && <Txt color="muted">Nothing found.</Txt>}
            {d.issues.map((x) => <Bar key={x.key} name={x.label} value={String(x.count)} part={x.count / issue} tone="danger" />)}
          </Card>
          <Card>
            <Txt v="heading">Names of your team in reviews</Txt>
            <Txt v="small" color="muted">Only what guests wrote. Not a measure of work: never use it for targets or rankings, or to ask staff to collect reviews.</Txt>
            {d.staffMentions.length === 0 ? <Txt color="muted">No names mentioned.</Txt> : <Txt translate="no">{d.staffMentions.map((s) => `${s.name} (${s.mentions})`).join(', ')}</Txt>}
          </Card>
          <Txt v="small" color="muted">{METHOD[d.analysis.method]}</Txt>
          <Txt v="small" color="muted">{`${d.analysis.analyzed} reviews analysed, counted ${dayClock(d.computedAt)}`}</Txt>
        </>
      )}
    </Screen>
  );
}
