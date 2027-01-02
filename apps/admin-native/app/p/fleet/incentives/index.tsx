import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badges, Tiles, useRun } from '@/components/fleet/parts';
import { useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Empty, Screen, StatTile, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { day, money } from '@/lib/format';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export interface Incentive { id: string; title: string; description: string | null; period: 'DAILY' | 'WEEKLY'; targetDeliveries: number; bonusAmount: number; startsAt: string; endsAt: string | null; isActive: boolean }

export default function Incentives() {
  const router = useRouter();
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const load = useLoad<{ incentives: Incentive[] }>('/api/platform/rider-incentives', { everyMs: 60_000 });
  const rows = load.data?.incentives ?? [];
  const on = rows.filter((i) => i.isActive);
  const decides = me?.role === 'SUPER_ADMIN';
  const add = () => router.push('/p/fleet/incentives/edit' as never);
  useQuickActions(decides ? [{ icon: 'add', label: 'New bonus target', onPress: add }] : null);

  const sure = async (title: string) => {
    const no = await confirmOwner(title);
    if (no) toast(no, 'danger');
    return no === null;
  };
  const turn = async (i: Incentive) => {
    const yes = await ask(i.isActive
      ? { title: 'Pause this bonus target?', body: `${i.title}: riders stop earning ${money(i.bonusAmount)} for it until you turn it on again.`, yes: 'Pause' }
      : { title: 'Turn on this bonus target?', body: `${i.title}: every rider who reaches ${i.targetDeliveries} deliveries earns ${money(i.bonusAmount)}.`, yes: 'Turn on' });
    if (yes === null || !(await sure('Change a rider bonus'))) return;
    await run(i.id, async () => { await api(`/api/platform/rider-incentives/${i.id}`, { method: 'PATCH', json: { isActive: !i.isActive } }); return i.isActive ? 'Paused' : 'Turned on'; });
    void load.reload();
  };
  const remove = async (i: Incentive) => {
    if ((await ask({ title: 'Delete this bonus target?', body: `${i.title}: this also removes the progress of every rider towards it. This cannot be undone.`, yes: 'Delete', danger: true })) === null || !(await sure('Delete a rider bonus'))) return;
    await run(i.id, async () => { await api(`/api/platform/rider-incentives/${i.id}`, { method: 'DELETE' }); return 'Deleted'; });
    void load.reload();
  };

  return (
    <Screen back title="Rider bonus targets" load={load}>
      <Txt color="muted">A rider who reaches the number of deliveries in a day or a week earns a fixed bonus.</Txt>
      <Tiles>
        <StatTile label="On now" value={String(on.length)} icon="trophy" tone="success" />
        <StatTile label="Daily" value={String(rows.filter((i) => i.period === 'DAILY').length)} icon="today" />
        <StatTile label="Weekly" value={String(rows.filter((i) => i.period === 'WEEKLY').length)} icon="calendar" />
      </Tiles>
      {!rows.length && <Empty icon="trophy-outline" title="No bonus targets yet" body="Make the first one to reward riders for a number of deliveries." action={decides ? <Button icon="add" title="New bonus target" onPress={add} /> : undefined} />}
      {rows.map((i) => (
        <Card key={i.id}>
          <Txt v="heading" translate="no">{i.title}</Txt>
          {i.description ? <Txt v="small" color="muted" translate="no">{i.description}</Txt> : null}
          <Badges>
            <Badge text={i.period === 'DAILY' ? 'Daily' : 'Weekly'} tone="info" icon="repeat" />
            <Badge text={`${i.targetDeliveries} deliveries`} icon="bicycle" />
            <Badge text={`Bonus ${money(i.bonusAmount)}`} tone="success" />
          </Badges>
          <Txt v="small" color="muted">{i.endsAt ? `From ${day(i.startsAt)} to ${day(i.endsAt)}` : `Starts on ${day(i.startsAt)}`}</Txt>
          {decides && (
            <>
              <Toggle title={i.isActive ? 'On' : 'Paused'} value={i.isActive} disabled={!!busy} onChange={() => void turn(i)} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button kind="outline" icon="create-outline" title="Edit" disabled={!!busy} onPress={() => router.push(`/p/fleet/incentives/edit?id=${i.id}` as never)} style={{ flexGrow: 1 }} />
                <Button kind="danger" icon="trash-outline" title="Delete" busy={busy === i.id} disabled={!!busy} onPress={() => void remove(i)} style={{ flexGrow: 1 }} />
              </View>
            </>
          )}
        </Card>
      ))}
    </Screen>
  );
}
