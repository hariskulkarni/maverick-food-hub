import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { ChoiceSheet } from '@/components/menu/parts';
import { big, Head, RoleBadge, useCsv, Wrap } from '@/components/people/parts';
import { useDebounced, useKept } from '@/components/platform/hooks';
import { readDay } from '@/components/platform/rules';
import { Fact } from '@/components/riders/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { auditActions } from '@/components/system/rules';
import { Button, Card, Empty, Field, IconButton, Screen, SearchField, Sheet, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface AuditRow {
  id: string; actorId: string | null; actorRole: string | null; restaurantId: string | null; action: string; entityType: string; entityId: string | null;
  before: unknown; after: unknown; ipAddress: string | null; userAgent: string | null; createdAt: string;
  actor: { id: string; name: string | null; email: string | null; phone: string | null; role: string } | null;
}
interface Log { rows: AuditRow[]; total: number; facets: { actions: string[]; entityTypes: string[] } }
const STEP = 50;
const NONE = { action: '', entityType: '', actorId: '', from: '', to: '' };
const actorName = (r: AuditRow) => r.actor?.name || r.actor?.email || r.actor?.phone || r.actorId || 'System';

export default function AuditLog() {
  const { c } = useTheme();
  const router = useRouter();
  const csv = useCsv();
  const [text, setText] = useState('');
  const [f, setF] = useState(NONE);
  const [take, setTake] = useState(STEP);
  const [oldest, setOldest] = useState(false);
  const [open, setOpen] = useState<'filters' | 'action' | 'entityType' | null>(null);
  const [row, setRow] = useState<AuditRow | null>(null);
  const q = useDebounced(text).trim();
  const late = useDebounced(f);
  const days = { from: late.from && readDay(late.from), to: late.to && readDay(late.to) };
  const sp = new URLSearchParams({ take: String(take) });
  for (const [k, v] of Object.entries({ q, action: late.action, entityType: late.entityType, actorId: late.actorId.trim(), from: days.from, to: days.to })) if (v) sp.set(k, v);
  const load = useKept(useLoad<Log>(`/api/app/admin/system/audit?${sp}`, { everyMs: 60_000 }));
  const d = load.data;
  const rows = oldest ? [...(d?.rows ?? [])].reverse() : d?.rows ?? [];
  const change = (x: Partial<typeof NONE>) => { setF({ ...f, ...x }); setTake(STEP); };
  const filtered = Object.values(f).some(Boolean);

  useQuickActions([
    { icon: 'options', label: 'Filters', onPress: () => setOpen('filters') },
    { icon: 'swap-vertical', label: oldest ? 'Newest first' : 'Oldest first', onPress: () => setOldest(!oldest) },
    { icon: 'share', label: 'Share this list', onPress: () => void csv('audit-log', [
      ['Time', 'Actor ID', 'Actor name', 'Actor role', 'Action', 'Entity type', 'Entity ID', 'IP', 'User agent'],
      ...rows.map((r) => [dayClock(r.createdAt), r.actorId, r.actor?.name ?? r.actor?.email ?? r.actor?.phone, r.actorRole ?? r.actor?.role, r.action, r.entityType, r.entityId, r.ipAddress, r.userAgent]),
    ]) },
  ]);

  return (
    <Screen title="Audit log" sub="Who changed what, and when" back load={load} scroll={false}
      right={<IconButton icon="options" label="Filters" dot={filtered} onPress={() => setOpen('filters')} />}
      top={<View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={(v) => { setText(v); setTake(STEP); }} placeholder="Action, record number or IP" /></View>}>
      <FlashList data={rows} keyExtractor={(r) => r.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={d ? <Txt v="small" color="muted" style={{ paddingBottom: space.md }}>{`${rows.length} of ${d.total} entries`}</Txt> : null}
        ListEmptyComponent={<Empty icon="document-text-outline" title="Nothing matches" body="Try other filters." />}
        ListFooterComponent={d && rows.length < d.total && take < 5000 ? <Button kind="outline" title="Show more" busy={load.busy} style={{ marginTop: space.md }} onPress={() => setTake(take + STEP)} /> : null}
        renderItem={({ item: r }) => (
          <Card onPress={() => setRow(r)} label={`${r.action}, ${actorName(r)}, ${dayClock(r.createdAt)}`}>
            <Txt v="strong" translate="no">{r.action}</Txt>
            <Wrap><Txt translate={r.actor ? 'no' : undefined}>{actorName(r)}</Txt>{(r.actorRole ?? r.actor?.role) ? <RoleBadge role={(r.actorRole ?? r.actor?.role)!} /> : null}</Wrap>
            <Txt v="small" color="muted" translate="no" numberOfLines={1}>{`${r.entityType}${r.entityId ? ` ${r.entityId}` : ''}`}</Txt>
            <Txt v="small" color="muted">{dayClock(r.createdAt)}</Txt>
          </Card>
        )} />

      <Sheet open={open === 'filters'} onClose={() => setOpen(null)} title="Filters">
        <Button kind="outline" icon="flash" title={f.action || 'Every action'} onPress={() => setOpen('action')} />
        <Button kind="outline" icon="cube" title={f.entityType || 'Every kind of record'} onPress={() => setOpen('entityType')} />
        <Field label="Account number of the person" value={f.actorId} onChangeText={(actorId) => change({ actorId })} autoCapitalize="none" autoCorrect={false} />
        <Field label="From day" value={f.from} onChangeText={(from) => change({ from })} placeholder="31/12/2026" keyboardType="numbers-and-punctuation" error={f.from.length >= 8 && !readDay(f.from) ? 'Type a day like 31/12/2026' : null} />
        <Field label="To day" value={f.to} onChangeText={(to) => change({ to })} placeholder="31/12/2026" keyboardType="numbers-and-punctuation" error={f.to.length >= 8 && !readDay(f.to) ? 'Type a day like 31/12/2026' : null} />
        <Button title="Show the list" onPress={() => setOpen(null)} />
        {filtered && <Button kind="plain" style={big} title="Clear the filters" onPress={() => { change(NONE); setOpen(null); }} />}
      </Sheet>
      <ChoiceSheet open={open === 'action'} title="Action" value={f.action} onClose={() => setOpen('filters')} onChange={(action) => { change({ action }); setOpen('filters'); }}
        options={[{ id: '', label: 'Every action' }, ...auditActions(d?.facets.actions ?? []).map((a) => ({ id: a, label: a, raw: true }))]} />
      <ChoiceSheet open={open === 'entityType'} title="Kind of record" value={f.entityType} onClose={() => setOpen('filters')} onChange={(entityType) => { change({ entityType }); setOpen('filters'); }}
        options={[{ id: '', label: 'Every kind of record' }, ...(d?.facets.entityTypes ?? []).map((a) => ({ id: a, label: a, raw: true }))]} />

      <Sheet open={!!row} onClose={() => setRow(null)} title="Entry">
        {row && (
          <>
            <Txt v="heading" translate="no" selectable>{row.action}</Txt>
            <Fact label="When">{dayClock(row.createdAt)}</Fact>
            <Fact label="Who" raw={!!row.actor}>{actorName(row)}</Fact>
            <Fact label="Account number" raw>{row.actorId ?? '—'}</Fact>
            <Fact label="Record" raw>{`${row.entityType}${row.entityId ? ` ${row.entityId}` : ''}`}</Fact>
            <Fact label="IP" raw>{row.ipAddress ?? '—'}</Fact>
            <Fact label="Restaurant" raw>{row.restaurantId ?? '—'}</Fact>
            {row.userAgent ? <Txt v="small" color="muted" translate="no" selectable>{row.userAgent}</Txt> : null}
            <Json title="Before" value={row.before} />
            <Json title="After" value={row.after} />
            {row.actor && <Button kind="soft" icon="person" title="Open the person" onPress={() => { const { id } = row.actor!; setRow(null); router.push(`/p/people/${id}`); }} />}
          </>
        )}
      </Sheet>
    </Screen>
  );
}

function Json({ title, value }: { title: string; value: unknown }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Head>{title}</Head>
      <ScrollView nestedScrollEnabled style={{ maxHeight: 260, backgroundColor: c.sunken, borderRadius: radius.md }} contentContainerStyle={{ padding: space.md }}>
        <Txt v="small" translate={value ? 'no' : undefined} selectable>{value ? JSON.stringify(value, null, 2) : 'Empty'}</Txt>
      </ScrollView>
    </View>
  );
}
