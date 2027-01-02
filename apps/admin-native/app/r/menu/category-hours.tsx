import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Chips, IconButton, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { dayChips, Note, TimeField, useUnsaved } from '@/components/menu/parts';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { copiedToAllDays, DAYS, nextWindow, PRESETS, type Hours } from '@/lib/menu-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function CategoryHours() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const path = `/api/admin/menu/categories/${id}/schedule`;
  const load = useLoad<{ name: string; scheduleEnabled: boolean; rows: Hours[] }>(path);
  const [edit, setEdit] = useState<{ on?: boolean; rows?: Hours[] }>({});
  const [day, setDay] = useState('0');
  const [busy, setBusy] = useState(false);
  const sort = (r: Hours[]) => [...r].sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMin - b.startMin);
  const on = edit.on ?? load.data?.scheduleEnabled ?? false;
  const rows = edit.rows ?? load.data?.rows ?? [];
  const today = Number(day);
  const dirty = !!load.data && (on !== load.data.scheduleEnabled || JSON.stringify(sort(rows)) !== JSON.stringify(sort(load.data.rows)));
  const leave = useUnsaved(dirty);
  const bad = (r: Hours) => r.startMin >= r.endMin;
  const mine = rows.filter((r) => r.dayOfWeek === today);
  const add = nextWindow(rows, today);
  const setRows = (next: Hours[]) => setEdit((e) => ({ ...e, rows: next }));
  const full = rows.length >= 64;

  async function run(work: () => Promise<unknown>, said: string) {
    setBusy(true);
    try { await work(); toast(said); leave(() => router.back()); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }
  async function turnOff() {
    if ((await ask({ title: 'Turn the hours off?', body: 'The hours are deleted. The category is then on whenever its switch is on.', yes: 'Turn the hours off', no: 'Keep them', danger: true })) === null) return;
    await run(() => api(path, { method: 'DELETE' }), 'The category is now on all day');
  }
  const save = () => (!on && load.data?.scheduleEnabled ? turnOff() : run(() => api(path, { method: 'PUT', json: { scheduleEnabled: on, rows: sort(rows) } }), 'Hours saved'));

  return (
    <Screen title="Category hours" sub={undefined} back load={load} footer={<Button title="Save hours" busy={busy} disabled={!dirty || (on && (rows.length === 0 || rows.some(bad)))} onPress={() => void save()} />}>
      <Txt v="heading" translate="no">{load.data?.name}</Txt>
      <Card><Toggle title="Only at set hours" sub={on ? 'Customers can order these dishes only in the hours below.' : 'The category is on whenever its switch is on.'} value={on} onChange={(v) => setEdit((e) => ({ ...e, on: v }))} /></Card>
      <Txt v="small" color="muted">Start from</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {PRESETS.map((p) => <Button key={p.name} small kind="outline" title={p.name} onPress={() => { setEdit({ on: true, rows: p.hours }); toast('Loaded. Check the hours, then save.', 'info'); }} style={{ minHeight: 48 }} />)}
      </View>
      {on && (
        <>
          <View style={{ marginHorizontal: -space.lg }}><Chips items={dayChips((d) => rows.filter((r) => r.dayOfWeek === d).length)} value={day} onChange={setDay} /></View>
          <Txt v="heading">{DAYS[today]}</Txt>
          {mine.length === 0 && <Txt color="muted">No hours on this day, so customers cannot order these dishes then.</Txt>}
          {rows.map((r, i) => r.dayOfWeek === today && (
            <Card key={i}>
              <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-end' }}>
                <TimeField label="From" value={r.startMin} onChange={(startMin) => setRows(rows.map((x, n) => (n === i ? { ...x, startMin } : x)))} />
                <TimeField label="Until" end value={r.endMin} onChange={(endMin) => setRows(rows.map((x, n) => (n === i ? { ...x, endMin } : x)))} />
                <IconButton icon="trash-outline" label="Remove these hours" tone="danger" onPress={() => setRows(rows.filter((_, n) => n !== i))} />
              </View>
              {bad(r) && <Txt v="small" color="danger">The end must be after the start.</Txt>}
            </Card>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {add && <Button kind="soft" icon="add" title="Add hours" disabled={full} onPress={() => setRows([...rows, add])} style={{ flexGrow: 1 }} />}
            {mine.length > 0 && <Button kind="outline" icon="copy-outline" title="Copy to all 7 days" disabled={mine.length * 7 > 64} onPress={() => { setRows(copiedToAllDays(rows, today)); toast('Copied to all 7 days'); }} style={{ flexGrow: 1 }} />}
          </View>
          {rows.length === 0 && <Note>Add at least one window, or switch the hours off. Without hours customers could never order from this category.</Note>}
          {rows.some(bad) && !mine.some(bad) && <Note tone="danger">{`The end must be after the start on ${DAYS[rows.find(bad)!.dayOfWeek]}.`}</Note>}
        </>
      )}
    </Screen>
  );
}
