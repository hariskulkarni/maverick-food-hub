import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Line, MoneyList, Pick } from '@/components/platform-money';
import { readDay } from '@/components/platform/rules';
import { Badge, Button, Card, Chips, Empty, Field, IconButton, Screen, SearchField, Sheet, Txt, useFeedback } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { COD, codCsv, codMatches, rupees, type CodBook } from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const SORTS = [['NEW', 'Newest'], ['OLD', 'Oldest'], ['DUE', 'Most cash']] as const;

export default function Cash() {
  const router = useRouter();
  const p = useLocalSearchParams<{ status?: string; riderId?: string }>();
  const load = useLoad<CodBook>('/api/app/admin/money/cod', { everyMs: 30_000, on: 'money' });
  const d = load.data;
  const { toast } = useFeedback();
  const [status, setStatus] = useState(p.status ?? '');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [riderId, setRiderId] = useState(p.riderId ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<string>('NEW');

  const text = q.trim().toLowerCase();
  const rest = (d?.rows ?? []).filter((r) => codMatches(r, { status: '', riderId, from: readDay(from) ?? '', to: readDay(to) ?? '' }) && `${r.code} ${r.rider ?? ''} ${r.phone ?? ''}`.toLowerCase().includes(text));
  const rows = rest.filter((r) => !status || r.status === status);
  if (sort === 'OLD') rows.reverse();
  if (sort === 'DUE') rows.sort((a, b) => b.due - a.due);
  const filtered = !!riderId || !!from || !!to;
  const bad = (v: string) => (v && !readDay(v) ? 'Write the day like 31/12/2026.' : null);

  async function share() {
    const file = new File(Paths.cache, 'flavrly-cash.csv');
    try {
      await file.write(`\uFEFF${codCsv(rows)}`); // the mark makes Excel read it as UTF-8
      await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'flavrly-cash.csv' });
    } catch { toast('The file could not be opened.', 'danger'); } finally {
      // It names people. The other app may still be reading it.
      setTimeout(() => { try { if (file.exists) file.delete(); } catch { /* the system clears its cache */ } }, 60_000);
    }
  }

  return (
    <Screen title="Cash on delivery" back load={load} scroll={false}
      right={<><IconButton icon="share-outline" label="Share as a CSV file" onPress={() => void share()} /><IconButton icon="options-outline" label="Filter" dot={filtered} onPress={() => setOpen(true)} /></>}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={q} onChangeText={setQ} placeholder="Order, rider or phone" /></View>
        <Chips<string> value={status} onChange={setStatus} items={[{ id: '', label: 'All', count: rest.length }, ...Object.entries(COD).map(([id, [label]]) => ({ id, label, count: rest.filter((r) => r.status === id).length }))]} />
      </>}>
      {d && (
        <MoneyList rows={rows} load={load} empty={<Empty icon="cash-outline" title="No cash records here" />}
          header={<><Card>
            <Line label="Still to hand over" value={rupees(d.kpi.pending)} strong />
            <Line label="Collected today" value={rupees(d.kpi.collectedToday)} />
            <Line label="Does not match" value={String(d.kpi.mismatches)} color={d.kpi.mismatches ? 'danger' : undefined} />
            {d.rows.length === 500 && <Txt v="small" color="muted">The list shows the newest 500 records.</Txt>}
          </Card>
          <Pick label="Rider" icon="bicycle" all="All riders" value={riderId} onChange={setRiderId} items={d.riders.map((r) => ({ id: r.id, name: r.name ?? r.phone ?? '—', sub: r.phone ?? undefined }))} /></>}>
          {(r) => (
            <Card onPress={() => router.push(`/p/money/cod/${r.id}`)} label={`${r.code}, ${r.rider ?? r.phone ?? ''}, ${rupees(r.due)}, ${COD[r.status]?.[0] ?? r.status}`}>
              <Line label={r.code} value={rupees(r.due)} strong raw />
              <Badge text={COD[r.status]?.[0] ?? r.status} tone={COD[r.status]?.[1]} />
              <Txt translate="no">{r.rider ?? r.phone ?? '—'}</Txt>
              <Txt v="small" color="muted">{r.collected === null ? dayClock(r.createdAt) : `${dayClock(r.createdAt)}, collected ${rupees(r.collected)}`}</Txt>
            </Card>
          )}
        </MoneyList>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Filter and sort">
        <Chips<string> value={sort} onChange={setSort} items={SORTS.map(([id, label]) => ({ id, label }))} />
        <Field label="From day" value={from} onChangeText={setFrom} placeholder="31/12/2026" keyboardType="numbers-and-punctuation" error={bad(from)} />
        <Field label="To day" value={to} onChangeText={setTo} placeholder="31/12/2026" keyboardType="numbers-and-punctuation" error={bad(to)} />
        <Button title="Show the list" onPress={() => setOpen(false)} />
        <Button kind="outline" title="Clear" onPress={() => { setRiderId(''); setFrom(''); setTo(''); setSort('NEW'); }} />
      </Sheet>
    </Screen>
  );
}
