import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Badges, useRun } from '@/components/fleet/parts';
import { Note } from '@/components/menu/parts';
import { call } from '@/components/riders/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Chips, Empty, Field, IconButton, Screen, Sheet, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { todayIst, words } from '@/lib/fleet';
import { day } from '@/lib/format';
import { dateFromTyped, dateToTyped } from '@/lib/map-core';
import { useSession } from '@/lib/session';
import { space, useTheme, type Tone } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Shift { id: string; date: string; startTime: string; endTime: string; zoneName: string | null; status: string; rider: { name: string | null; phone: string | null } }
interface Answer { shifts: Shift[]; counts: { upcoming: number; completed: number; missed: number } }
const TONE: Record<string, Tone> = { BOOKED: 'info', STARTED: 'success', COMPLETED: 'neutral', MISSED: 'danger', CANCELLED: 'neutral' };
const LIMIT = 500;

export default function Shifts() {
  const { c } = useTheme();
  const { me } = useSession();
  const { busy, run } = useRun();
  const load = useLoad<Answer>('/api/app/admin/fleet/shifts', { everyMs: 30_000, on: 'riders' });
  const [status, setStatus] = useState('ALL');
  const [days, setDays] = useState({ from: '', to: '' });
  const [picking, setPicking] = useState(false);
  const all = load.data?.shifts ?? [];
  const today = todayIst();
  const shown = all.filter((s) => (status === 'ALL' || s.status === status) && (!days.from || s.date >= days.from) && (!days.to || s.date <= days.to));
  const at = (s: Shift) => `${s.date} ${s.startTime}`;
  const next = shown.filter((s) => s.date >= today).sort((a, b) => at(a).localeCompare(at(b)));
  const past = shown.filter((s) => s.date < today).sort((a, b) => at(b).localeCompare(at(a)));
  const rows: (Shift | string)[] = [...(next.length ? [`Today and later (${next.length})`, ...next] : []), ...(past.length ? [`Earlier (${past.length})`, ...past] : [])];
  const n = load.data?.counts;

  const sweep = async () => {
    await run('sweep', async () => {
      const { flipped } = await api<{ flipped: number }>('/api/platform/jobs/rider-shift-missed/run', { method: 'POST' });
      return flipped ? `${flipped} shifts marked as missed` : 'No missed shifts found';
    });
    void load.reload();
  };
  useQuickActions([
    { icon: 'calendar', label: 'Choose days', onPress: () => setPicking(true) },
    ...(me?.role === 'SUPER_ADMIN' ? [{ icon: 'alarm' as const, label: 'Look for missed shifts', onPress: () => { if (!busy) void sweep(); } }] : []),
  ]);

  return (
    <Screen back title="Rider shifts" load={load} scroll={false}
      top={<Chips<string> value={status} onChange={setStatus} items={[{ id: 'ALL', label: 'All' }, ...Object.keys(TONE).map((id) => ({ id, label: words(id), count: all.filter((s) => s.status === id).length }))]} />}>
      <FlashList data={rows} keyExtractor={(r) => (typeof r === 'string' ? r : r.id)} getItemType={(r) => (typeof r === 'string' ? 'head' : 'row')} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={
          <View style={{ gap: space.sm }}>
            <Badges>
              <Badge tone="info" text={`${n?.upcoming ?? 0} to come`} />
              <Badge tone="success" text={`${n?.completed ?? 0} completed`} />
              <Badge tone="danger" text={`${n?.missed ?? 0} missed`} />
            </Badges>
            {days.from || days.to ? <Button kind="soft" icon="close" title="Show all days" onPress={() => setDays({ from: '', to: '' })} /> : null}
            {all.length === LIMIT && <Note tone="neutral">{`The newest ${LIMIT} shifts show here.`}</Note>}
          </View>}
        ListEmptyComponent={<Empty icon="calendar-outline" title="No shifts here" />}
        renderItem={({ item: s }) => typeof s === 'string' ? <Txt v="heading" accessibilityRole="header" style={{ paddingTop: space.lg, paddingBottom: space.sm }}>{s}</Txt> : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: c.border }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt v="strong" translate="no">{s.rider.name ?? s.rider.phone ?? 'Rider'}</Txt>
              <Txt v="small" num>{`${day(s.date)}, from ${s.startTime} to ${s.endTime}`}</Txt>
              {s.zoneName ? <Txt v="small" color="muted" translate="no">{s.zoneName}</Txt> : null}
              <Badges><Badge text={words(s.status)} tone={TONE[s.status]} /></Badges>
            </View>
            {s.rider.phone && <IconButton icon="call" label="Call the rider" onPress={() => call(s.rider.phone!)} />}
          </View>
        )} />
      {picking && <Days days={days} onClose={() => setPicking(false)} onPick={(d) => { setDays(d); setPicking(false); }} />}
    </Screen>
  );
}

function Days({ days, onPick, onClose }: { days: { from: string; to: string }; onPick: (d: { from: string; to: string }) => void; onClose: () => void }) {
  const [from, setFrom] = useState(dateToTyped(days.from));
  const [to, setTo] = useState(dateToTyped(days.to));
  const bad = (x: string) => (x.trim() && !dateFromTyped(x) ? 'Enter the date as day, month, year. Example: 31/01/2027' : null);
  const a = dateFromTyped(from) ?? '', b = dateFromTyped(to) ?? '';
  const turned = !!a && !!b && b < a;
  return (
    <Sheet open onClose={onClose} title="Choose days">
      <Field label="From" value={from} onChangeText={setFrom} error={bad(from)} placeholder="dd/mm/yyyy" keyboardType="numbers-and-punctuation" maxLength={10} />
      <Field label="To" value={to} onChangeText={setTo} error={bad(to) ?? (turned ? 'The last day is before the first.' : null)} placeholder="dd/mm/yyyy" keyboardType="numbers-and-punctuation" maxLength={10} />
      <Button title="Show" disabled={!!bad(from) || !!bad(to) || turned} onPress={() => onPick({ from: a, to: b })} />
    </Sheet>
  );
}
