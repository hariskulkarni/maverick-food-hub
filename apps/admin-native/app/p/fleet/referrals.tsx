import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Badges, Tiles, useRun } from '@/components/fleet/parts';
import { Fact } from '@/components/riders/parts';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Screen, StatTile, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { REFERRAL, type Referral } from '@/lib/fleet';
import { dayClock, money } from '@/lib/format';
import { useSession } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Row { id: string; code: string; refereePhone: string | null; refereeName: string | null; status: Referral; bonusAmount: number; createdAt: string; qualifiedAt: string | null; rewardedAt: string | null; referrer: { name: string | null; phone: string | null } }
interface Answer { referrals: Row[]; rewardedTotals: { count: number; totalBonus: number } }

export default function Referrals() {
  const { c } = useTheme();
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const load = useLoad<Answer>('/api/platform/rider-referrals', { everyMs: 60_000, on: 'riders' });
  const [state, setState] = useState<Referral | 'ALL'>('ALL');
  const all = load.data?.referrals ?? [];
  const states = Object.keys(REFERRAL) as Referral[];
  const rows = state === 'ALL' ? states.flatMap((s) => all.filter((r) => r.status === s)) : all.filter((r) => r.status === state);
  const canWrite = !!me?.can.includes('riders:write');
  const canPay = !!me?.can.includes('finance:write');

  const step = async (r: Row) => {
    const { next, step: title } = REFERRAL[r.status];
    if (!next) return;
    if (next === 'REWARDED') {
      const no = await confirmOwner('Pay a referral bonus');
      if (no !== null) { if (no) toast(no, 'danger'); return; }
      if ((await ask({ title: 'Pay this bonus?', body: `${money(r.bonusAmount)} goes to the earnings of ${r.referrer.name ?? r.referrer.phone ?? 'the rider who referred'}. This cannot be undone.`, yes: `Pay ${money(r.bonusAmount)}` })) === null) return;
    } else if ((await ask({ title: `${title}?`, body: `${r.refereeName ?? r.refereePhone ?? r.code}: this cannot be taken back.`, yes: title })) === null) return;
    await run(r.id, async () => {
      const a = await api<{ bonusCredited: number }>(`/api/platform/rider-referrals/${r.id}`, { method: 'PATCH', json: { status: next } });
      return a.bonusCredited > 0 ? `Rewarded. ${money(a.bonusCredited)} added to the earnings.` : 'Saved';
    });
    // Also after a lost answer: the list then shows what the server really did.
    void load.reload();
  };

  return (
    <Screen back title="Rider referrals" load={load} scroll={false}
      top={<Chips<Referral | 'ALL'> value={state} onChange={setState} items={[{ id: 'ALL', label: 'All', count: all.length }, ...states.map((s) => ({ id: s, label: REFERRAL[s].text, count: all.filter((r) => r.status === s).length }))]} />}>
      <FlashList data={rows} extraData={busy} keyExtractor={(r) => r.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={
          <View style={{ paddingBottom: space.md, gap: space.md }}>
            <Tiles>
              <StatTile label="Rewarded" value={String(load.data?.rewardedTotals.count ?? 0)} icon="gift" tone="success" />
              <StatTile label="Bonus paid out" value={money(load.data?.rewardedTotals.totalBonus)} icon="cash" />
            </Tiles>
            {state !== 'ALL' && rows.length > 0 && <Txt v="small" color="muted">{`Bonus of this list: ${money(rows.reduce((s, r) => s + r.bonusAmount, 0))}`}</Txt>}
          </View>}
        ListEmptyComponent={<Empty icon="gift-outline" title="No referrals here" body="They appear when riders share their codes." />}
        renderItem={({ item: r }) => {
          const s = REFERRAL[r.status];
          return (
            <Card>
              <Badges><Badge text={s.text} tone={s.tone} /><Badge text={`Bonus ${money(r.bonusAmount)}`} /></Badges>
              <Fact label="Referred by" raw>{r.referrer.name ?? '—'}</Fact>
              {r.referrer.phone ? <Fact label="Phone" raw>{r.referrer.phone}</Fact> : null}
              <Fact label="New rider" raw>{r.refereeName ?? '—'}</Fact>
              {r.refereePhone ? <Fact label="Phone" raw>{r.refereePhone}</Fact> : null}
              <Fact label="Code" raw>{r.code}</Fact>
              <Txt v="small" color="muted">{`Made on ${dayClock(r.createdAt)}`}</Txt>
              {r.qualifiedAt ? <Txt v="small" color="muted">{`Qualified on ${dayClock(r.qualifiedAt)}`}</Txt> : null}
              {r.rewardedAt ? <Txt v="small" color="muted">{`Rewarded on ${dayClock(r.rewardedAt)}`}</Txt> : null}
              {s.next === 'REWARDED' && !canPay ? <Txt v="small" color="muted">A super admin pays the bonus.</Txt>
                : s.next && canWrite ? <Button kind={s.next === 'REWARDED' ? 'primary' : 'soft'} title={s.step} busy={busy === r.id} disabled={!!busy} onPress={() => void step(r)} /> : null}
            </Card>
          );
        }} />
    </Screen>
  );
}
