import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { ChoiceSheet } from '@/components/menu/parts';
import { big, useSteps, Wrap } from '@/components/people/parts';
import { useDebounced, useKept } from '@/components/platform/hooks';
import { Fact } from '@/components/riders/parts';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { count } from '@/components/system/rules';
import { OBS, RangeChips, State, useWatch, useWatchActions } from '@/components/system/watch';
import { Badge, Button, Card, Chips, Empty, IconButton, Screen, SearchField, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { ago } from '@/lib/format';
import { radius, space, useTheme } from '@/lib/theme';

interface Failure {
  id: string; level: string; kind: string; source: string; message: string; digest: string | null; sampleStack: string | null; method: string | null; path: string | null; route: string | null;
  requestId: string | null; release: string | null; statusCode: number | null; count: number; firstSeenAt: string; lastSeenAt: string; resolvedAt: string | null;
}
interface Answer { rows: Failure[]; total: number; unresolvedByKind: Record<string, number>; areas: { key: string; label: string }[] }
const KIND: Record<string, string> = { SERVER: 'Server', CLIENT: 'Browser', NATIVE: 'Rider app' };

export default function Errors() {
  const { c } = useTheme();
  const [kind, setKind] = useState('');
  const [solved, setSolved] = useState('false');
  const [area, setArea] = useState('');
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [areas, setAreas] = useState(false);
  const q = useDebounced(text).trim();
  const load = useKept(useWatch<Answer>(`errors?range={range}&limit=150&${new URLSearchParams({ ...(kind && { kind }), ...(solved && { resolved: solved }), ...(area && { area }), ...(q && { q }) })}`));
  const { busy, run, toast } = useSteps(load.reload);
  useWatchActions([{ icon: 'checkmark-done', label: 'Solved errors', onPress: () => setSolved('true') }]);
  const d = load.data;
  const mark = (r: Failure) => void run(r.id, async () => {
    await api(`${OBS}/errors/${r.id}/resolve`, { json: { resolved: !r.resolvedAt } });
    toast(r.resolvedAt ? 'Open again' : 'Marked as solved');
  });

  return (
    <Screen title="Errors" sub={area ? d?.areas.find((x) => x.key === area)?.label : undefined} back load={load} scroll={false}
      right={<IconButton icon="options" label="Part of Flavrly" dot={!!area} onPress={() => setAreas(true)} />}
      top={<>
        <RangeChips />
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Message, route or request" /></View>
        <Chips<string> value={kind} onChange={setKind} items={[{ id: '', label: 'Everywhere' }, ...Object.entries(KIND).map(([id, label]) => ({ id, label, count: d && (d.unresolvedByKind[id] ?? 0) }))]} />
        <Chips<string> value={solved} onChange={setSolved} items={[{ id: 'false', label: 'Open' }, { id: 'true', label: 'Solved' }, { id: '', label: 'All' }]} />
      </>}>
      <FlashList data={d?.rows ?? []} keyExtractor={(r) => r.id} extraData={[open, busy]} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="checkmark-done-outline" title="No errors here" body="Errors of the server, the browser and the rider app would show here." />}
        ListFooterComponent={d && d.total > d.rows.length ? <Txt v="small" color="muted" style={{ paddingTop: space.md }}>{`The latest ${d.rows.length} of ${d.total}. Search or filter to find the others.`}</Txt> : null}
        renderItem={({ item: r }) => (
          <Card>
            <Wrap>
              <State status={r.level === 'ERROR' ? 'FAILED' : 'WARNING'} label={r.level === 'ERROR' ? 'Error' : r.level === 'WARN' ? 'Warning' : r.level} />
              <Badge text={KIND[r.kind] ?? r.kind} />
              {r.resolvedAt && <State status="RESOLVED" />}
            </Wrap>
            <Txt v="strong" translate="no" numberOfLines={open === r.id ? undefined : 4}>{r.message}</Txt>
            <Txt v="small" color="muted" translate="no">{r.route ?? r.source}</Txt>
            <Txt v="small" color="muted">{`${count(r.count)} times, the last ${ago(r.lastSeenAt)}, the first ${ago(r.firstSeenAt)}`}</Txt>
            {open === r.id && (
              <>
                <Fact label="From" raw>{r.source}</Fact>
                <Fact label="Path" raw>{`${r.method ? `${r.method} ` : ''}${r.path ?? '—'}`}</Fact>
                {r.statusCode ? <Fact label="Answer code" raw>{String(r.statusCode)}</Fact> : null}
                <Fact label="One of the requests" raw>{r.requestId ?? '—'}</Fact>
                <Fact label="Version" raw>{r.release ?? '—'}</Fact>
                {r.digest ? <Fact label="Mark" raw>{r.digest}</Fact> : null}
                {r.sampleStack ? <View style={{ backgroundColor: c.sunken, borderRadius: radius.md, padding: space.md }}><Txt v="small" translate="no" selectable style={{ fontFamily: 'monospace' }}>{r.sampleStack}</Txt></View> : null}
              </>
            )}
            <Wrap>
              <Button small style={big} kind="outline" title={open === r.id ? 'Less' : 'Details'} onPress={() => setOpen(open === r.id ? null : r.id)} />
              <Button small style={big} kind="soft" icon={r.resolvedAt ? 'arrow-undo' : 'checkmark'} title={r.resolvedAt ? 'Open it again' : 'It is solved'} busy={busy === r.id} disabled={!!busy} onPress={() => mark(r)} />
            </Wrap>
          </Card>
        )} />
      <ChoiceSheet open={areas} title="Part of Flavrly" value={area} options={[{ id: '', label: 'Every part' }, ...(d?.areas ?? []).map((x) => ({ id: x.key, label: x.label }))]} onClose={() => setAreas(false)} onChange={(v) => { setArea(v); setAreas(false); }} />
    </Screen>
  );
}
