import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Bar, Line, ListScreen } from '@/components/coupons/parts';
import { Badge, Card, Empty, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Row { id: string; userName: string | null; userPhone: string | null; userEmail: string | null; value: number; target: number; percent: number; completed: boolean; updatedAt: string }

export default function ChallengeProgress() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad<{ challenge: { name: string }; progress: Row[] }>(`/api/admin/challenges/${id}/progress`, { everyMs: 60_000 });
  return (
    <ListScreen title="Customer progress" load={load} rows={load.data?.progress ?? []}
      header={load.data && <><Txt v="heading" translate="no">{load.data.challenge.name}</Txt><Txt v="small" color="muted">The 50 customers whose progress changed most recently.</Txt></>}
      empty={<Empty icon="ribbon-outline" title="No one's started this challenge yet" body="A customer appears here when a delivered order matches the rule." />}
      render={(r) => (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Txt v="strong" translate="no">{r.userName ?? '—'}</Txt>
              <Txt v="small" color="muted" translate="no">{r.userPhone ?? r.userEmail ?? '—'}</Txt>
            </View>
            <Badge text={r.completed ? 'Completed' : 'In progress'} tone={r.completed ? 'success' : 'neutral'} icon={r.completed ? 'checkmark' : undefined} />
          </View>
          <Bar part={r.percent / 100} done={r.completed} />
          <Line label="Progress" value={`${r.value.toLocaleString('en-IN')} of ${r.target.toLocaleString('en-IN')}`} />
          <Line label="Updated" value={dayClock(r.updatedAt)} />
        </Card>
      )} />
  );
}
