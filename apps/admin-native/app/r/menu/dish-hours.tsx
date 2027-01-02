import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { TimeField, useUnsaved } from '@/components/menu/parts';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { DAYS } from '@/lib/menu-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Day { dayOfWeek: number; openMin: number; closeMin: number; closed: boolean }

export default function DishHours() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const path = `/api/admin/menu/items/${id}/schedule`;
  const load = useLoad<{ hasSchedule: boolean; days: Day[] }>(path);
  const [edits, setEdits] = useState<Record<number, Day>>({});
  const [busy, setBusy] = useState(false);
  const days = (load.data?.days ?? []).map((d) => edits[d.dayOfWeek] ?? d);
  const dirty = JSON.stringify(days) !== JSON.stringify(load.data?.days ?? []);
  const leave = useUnsaved(dirty);
  const wrong = (d: Day) => !d.closed && d.openMin === d.closeMin;
  const none = days.every((d) => d.closed);

  async function put(next: Day[], said: string) {
    setBusy(true);
    try { await api(path, { method: 'PUT', json: { days: next } }); toast(said); leave(() => router.back()); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }
  async function clear() {
    if ((await ask({ title: 'Remove the hours of this dish?', body: 'It is then served whenever the restaurant is open.', yes: 'Remove the hours', no: 'Keep them', danger: true })) === null) return;
    await put(DAYS.map((_, dayOfWeek) => ({ dayOfWeek, openMin: 0, closeMin: 0, closed: true })), 'Hours removed');
  }

  return (
    <Screen title="Hours of this dish" back load={load} footer={<Button title="Save hours" busy={busy} disabled={!dirty || days.some(wrong)} onPress={() => void put(days, 'Hours saved')} />}>
      <Txt v="heading" translate="no">{name}</Txt>
      <Txt color="muted">{none ? 'Served whenever the restaurant is open. Switch a day on to serve it only then.' : 'Served only on the days and hours below. An end before the start means after midnight.'}</Txt>
      {days.map((d) => {
        const set = (patch: Partial<Day>) => setEdits((e) => ({ ...e, [d.dayOfWeek]: { ...d, ...patch } }));
        return (
          <Card key={d.dayOfWeek}>
            <Toggle title={DAYS[d.dayOfWeek]!} sub={d.closed ? (none ? 'Same hours as the restaurant' : 'Not served') : undefined} value={!d.closed}
              onChange={(on) => set(on && d.openMin === d.closeMin ? { closed: false, openMin: 660, closeMin: 1380 } : { closed: !on })} />
            {!d.closed && (
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <TimeField label="From" value={d.openMin} onChange={(openMin) => set({ openMin })} />
                <TimeField label="Until" end value={d.closeMin} onChange={(closeMin) => set({ closeMin })} />
              </View>
            )}
            {wrong(d) && <Txt v="small" color="danger">Start and end cannot be the same.</Txt>}
          </Card>
        );
      })}
      {load.data?.hasSchedule && <Button kind="plain" icon="trash-outline" title="Remove these hours" disabled={busy} onPress={() => void clear()} />}
    </Screen>
  );
}
