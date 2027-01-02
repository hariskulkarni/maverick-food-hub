import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { useTableFile } from '@/components/fleet/parts';
import { Pick } from '@/components/menu/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, IconButton, Screen, Sheet, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { BUG_AREA_LABEL, BUG_STATUS_LABEL, BUG_TONE, ROLE_LABEL, roleName, type BugArea, type BugRow, type BugStatus } from '@/lib/support-tickets';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Answer { rows: BugRow[]; counts: Partial<Record<BugStatus, number>>; more: boolean }
const choices = (of: Record<string, string>) => [{ id: 'ALL', label: 'All' }, ...Object.entries(of).map(([id, label]) => ({ id, label }))];

export default function Bugs() {
  const { c } = useTheme();
  const router = useRouter();
  const { toast } = useFeedback();
  const file = useTableFile();
  const [status, setStatus] = useState<BugStatus | 'ALL'>('NEW');
  const [area, setArea] = useState('ALL');
  const [role, setRole] = useState('ALL');
  const [alike, setAlike] = useState('');
  const [filters, setFilters] = useState(false);
  const query = new URLSearchParams(Object.entries({ status, area, role, fingerprint: alike || 'ALL' }).filter(([, v]) => v !== 'ALL')).toString();
  const load = useLoad<Answer>(`/api/platform/bugs?${query}`, { everyMs: 30_000, on: 'support' });
  // Pages after the first, for one set of filters only.
  const [older, setOlder] = useState<{ query: string; rows: BugRow[]; more: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const extra = older?.query === query ? older : null;
  const first = load.data?.rows ?? [];
  const rows = [...first, ...(extra?.rows ?? []).filter((r) => !first.some((f) => f.id === r.id))];
  const more = extra ? extra.more : !!load.data?.more;
  const narrowed = area !== 'ALL' || role !== 'ALL';

  async function loadOlder() {
    const last = rows.at(-1);
    if (!last || busy) return;
    setBusy(true);
    try {
      const d = await api<Answer>(`/api/platform/bugs?${query}&before=${encodeURIComponent(last.createdAt)}`);
      setOlder({ query, rows: [...(extra?.rows ?? []), ...d.rows], more: d.more });
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }
  useQuickActions([
    { icon: 'options', label: 'Filter the reports', onPress: () => setFilters(true) },
    ...(rows.length ? [{ icon: 'download' as const, label: 'Download these reports', onPress: () => void file.get(`/api/platform/bugs/export?${query}`, 'bug-reports.zip') }] : []),
    { icon: 'key', label: 'Access keys', onPress: () => router.push('/p/support/bugs/keys') },
  ]);
  return (
    <Screen title="Bug reports" back load={load} scroll={false} right={<IconButton icon={narrowed ? 'funnel' : 'funnel-outline'} label="Area and role" onPress={() => setFilters(true)} />}
      top={<>
        <Chips<BugStatus | 'ALL'> value={status} onChange={setStatus} items={[...(Object.keys(BUG_STATUS_LABEL) as BugStatus[]).map((id) => ({ id, label: BUG_STATUS_LABEL[id], count: load.data?.counts[id] })), { id: 'ALL', label: 'All' }]} />
        {alike ? <View style={{ paddingHorizontal: space.lg }}><Button kind="soft" icon="close" title="Same problem only. Show all" onPress={() => setAlike('')} /></View> : null}
      </>}>
      <FlashList data={rows} keyExtractor={(r) => r.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={() => { setOlder(null); load.refresh(); }} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="bug-outline" title="No reports match" />}
        ListFooterComponent={more ? <View style={{ paddingTop: space.md }}><Button kind="outline" title="Show older reports" busy={busy} onPress={() => void loadOlder()} /></View> : null}
        renderItem={({ item: r }) => (
          <Card onPress={() => router.push(`/p/support/bugs/${r.id}`)} label={r.message}>
            <Txt v="strong" translate="no" numberOfLines={3}>{r.message}</Txt>
            <Txt v="small" color="muted" translate="no" numberOfLines={2}>{r.path}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Badge text={BUG_STATUS_LABEL[r.status]} tone={BUG_TONE[r.status]} />
              <Badge text={BUG_AREA_LABEL[r.area as BugArea] ?? r.area} />
              <Badge text={roleName(r.role)} icon="person-outline" />
              {r.hasPicture && <Badge text="Picture" icon="camera" />}
            </View>
            <Txt v="small" color="muted">{dayClock(r.createdAt)}</Txt>
            {r.alike > 1 && !alike && <Button kind="plain" icon="copy-outline" title={`${r.alike} alike`} onPress={() => { setStatus('ALL'); setArea('ALL'); setRole('ALL'); setAlike(r.fingerprint); }} />}
          </Card>
        )} />
      <Sheet open={filters} onClose={() => setFilters(false)} title="Filter the reports">
        <Pick label="Area" value={area} onChange={setArea} options={choices(BUG_AREA_LABEL)} />
        <Pick label="Role" value={role} onChange={setRole} options={choices(ROLE_LABEL)} />
        {narrowed && <Button kind="plain" title="Clear the filters" onPress={() => { setArea('ALL'); setRole('ALL'); }} />}
      </Sheet>
      {file.sheet}
    </Screen>
  );
}
