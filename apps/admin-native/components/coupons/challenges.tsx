/** The challenges of a restaurant (read only) and of the platform (`manage`). */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Bar, Line, ListScreen, Tiles, useRun } from '@/components/coupons/parts';
import { Pick } from '@/components/menu/parts';
import { Badge, Button, Card, Chips, Empty, SearchField, StatTile, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { period } from '@/lib/coupons';
import { challengeLook, completion, rewardText, targetText, typeLabel, TYPES, windowLabel, type Challenge, type Challenges } from '@/lib/coupons-rewards';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

/** Asked before a pause, from the list and from the editor. */
export const pauseQuestion = (name: string) => ({ title: `Pause the challenge ${name}?`, body: 'Customers stop earning new rewards immediately. Coupons already issued stay valid.', yes: 'Pause', danger: true });
type State = 'active' | 'upcoming' | 'expired' | 'all';
const STATES: { id: State; label: string }[] = [{ id: 'active', label: 'Active' }, { id: 'upcoming', label: 'Upcoming' }, { id: 'expired', label: 'Paused or ended' }, { id: 'all', label: 'All' }];

export function ChallengeList({ path, manage }: { path: string; manage?: boolean }) {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const load = useLoad<Challenges>(path, { everyMs: 60_000 });
  const [state, setState] = useState<State>('active');
  const [type, setType] = useState('all');
  const [search, setSearch] = useState('');
  const all = load.data?.challenges ?? [];
  const some = all.length > 0;
  const q = search.trim().toLowerCase();
  const rows = all.filter((c) => (state === 'all' || c.lifecycle === state) && (type === 'all' || c.type === type) && `${c.name} ${c.description ?? ''}`.toLowerCase().includes(q));
  const done = completion(all);

  async function setActive(c: Challenge, isActive: boolean) {
    if (!isActive && (await ask(pauseQuestion(c.name))) === null) return;
    // DELETE only switches it off; the website does the same, so the audit log says "deactivate".
    await run(c.id, async () => { await api(`/api/admin/challenges/${c.id}`, isActive ? { method: 'PATCH', json: { isActive } } : { method: 'DELETE' }); toast(isActive ? 'Challenge resumed' : 'Challenge paused'); });
    await load.reload();
  }

  return (
    <ListScreen title="Challenges" load={load} rows={rows}
      footer={manage && <Button title="New challenge" icon="add" onPress={() => router.push('/p/rewards/challenge')} />}
      top={some && <>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={search} onChangeText={setSearch} placeholder="Search by name or description" /></View>
        <Chips value={state} onChange={setState} items={STATES.map((s) => ({ ...s, count: s.id === 'all' ? all.length : all.filter((c) => c.lifecycle === s.id).length }))} />
      </>}
      header={some ? <>
        <Tiles>
          <StatTile icon="trophy" tone="success" label="Active" value={String(all.filter((c) => c.lifecycle === 'active').length)} sub="Currently running" />
          <StatTile icon="people" label="Total participants" value={done.started.toLocaleString('en-IN')} sub="Customers in progress" />
          <StatTile icon="gift" label="Rewards this month" value={String(load.data!.rewardsThisMonth)} sub="Issued since the 1st" />
          <StatTile icon="trending-up" label="Completion rate" value={`${done.percent}%`} sub="Completed ÷ started" />
        </Tiles>
        <Pick label="Challenge type" value={type} onChange={setType} options={[{ id: 'all', label: 'All types' }, ...TYPES.map(({ id, label }) => ({ id, label }))]} />
      </> : null}
      empty={some ? <Empty icon="search" title="No challenges match the current filter" body="Try another type or status, or clear the search." />
        : <Empty icon="trophy-outline" title="No challenges yet" body={manage ? 'Customers who reach the target get a coupon code of their own.' : 'The platform team sets challenges up. Any that run at your restaurant appear here.'} />}
      render={(c) => (
        <ChallengeCard c={c} manage={manage}>
          {manage && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button small kind="soft" icon="eye-outline" title="Observe" style={big} onPress={() => router.push({ pathname: '/p/rewards/progress', params: { id: c.id } })} />
              <Button small kind="soft" icon="create-outline" title="Edit" style={big} onPress={() => router.push({ pathname: '/p/rewards/challenge', params: { id: c.id } })} />
              <Button small kind="outline" icon={c.isActive ? 'pause' : 'play'} title={c.isActive ? 'Pause' : 'Resume'} style={big} busy={busy === c.id} disabled={!!busy} onPress={() => void setActive(c, !c.isActive)} />
            </View>
          )}
        </ChallengeCard>
      )} />
  );
}
const big = { flexGrow: 1, minHeight: 48 } as const;

function ChallengeCard({ c, manage, children }: { c: Challenge; manage?: boolean; children?: ReactNode }) {
  const look = challengeLook(c);
  const n = c.counters;
  const where = c.restaurant?.name ?? c.brand?.name;
  return (
    <Card>
      <Txt v="heading" translate="no">{c.name}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Badge text={look.label} tone={look.tone} />
        <Badge text={typeLabel(c.type)} />
        <Badge text={windowLabel(c.window)} />
        {c.priority !== 0 && <Badge text={`Priority ${c.priority}`} />}
      </View>
      {c.description ? <Txt v="small" color="muted" translate="no" numberOfLines={2}>{c.description}</Txt> : null}
      <Line label="Target" value={targetText(c)} />
      <Line label="Reward" value={rewardText(c)} />
      <Line label="Reward validity" value={`${c.rewardValidityDays} days`} />
      <Line label="Valid" value={period(c.validFrom, c.validTo)} />
      {(manage || !n) && <Line label="Runs at" value={where ?? 'All restaurants'} raw={!!where} />}
      {n && <Line label="In progress" value={String(n.participantCount)} />}
      {n && <Line label="Completed" value={String(n.completedCount)} />}
      {n && <Line label="Rewards given" value={c.totalLimit ? `${n.totalIssued} of ${c.totalLimit}` : `${n.totalIssued}, no limit`} />}
      {n && c.totalLimit ? <Bar part={n.totalIssued / c.totalLimit} /> : null}
      <Txt v="small" color="muted">{c.restaurantId ? 'The restaurant pays the reward. The code works only there.' : 'Flavrly pays the reward. The code works at every restaurant, and the restaurant is paid in full.'}</Txt>
      {children}
    </Card>
  );
}
