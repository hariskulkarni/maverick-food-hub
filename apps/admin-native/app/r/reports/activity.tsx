import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Card, Chips, Empty, Screen, Sheet, Txt } from '@/components/ui';
import { ago, dayClock } from '@/lib/format';
import { inSpan } from '@/lib/reports';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Change { id: string; action: string; at: string; role: string; text: string; before?: unknown; after?: unknown }
const KINDS = [{ id: '', label: 'All' }, { id: 'menu.', label: 'Menu' }, { id: 'integration.', label: 'Integrations' }];
const SPANS = [{ id: 'today', label: 'Today' }, { id: '7', label: '7 days' }, { id: '30', label: '30 days' }, { id: 'all', label: 'All time' }];
const ROLE: Record<string, string> = { ADMIN: 'Restaurant admin', SUPER_ADMIN: 'Flavrly admin', ADMIN_ASSIST: 'Flavrly assistant', KITCHEN: 'Kitchen' };

export default function Activity() {
  const { c } = useTheme();
  const load = useLoad<{ rows: Change[] }>('/api/app/admin/reports/activity', { everyMs: 60_000 });
  const [kind, setKind] = useState('');
  const [span, setSpan] = useState('7');
  const [open, setOpen] = useState<Change | null>(null);
  const rows = (load.data?.rows ?? []).filter((r) => r.action.startsWith(kind) && inSpan(r.at, span, load.at));
  return (
    <Screen title="Activity" sub="Changes of the menu and of integrations" back load={load} scroll={false}
      top={<><Chips value={kind} onChange={setKind} items={KINDS} /><Chips value={span} onChange={setSpan} items={SPANS} /></>}>
      <FlashList data={rows} keyExtractor={(r) => r.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="time-outline" title="No activity in this range" body="The list holds the 50 newest changes." />}
        renderItem={({ item: r }) => {
          const more = r.before !== undefined;
          return (
            <Card onPress={more ? () => setOpen(r) : undefined} label={`${r.text}, ${ago(r.at)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Ionicons name={r.action.startsWith('integration.') ? 'settings-outline' : r.action.startsWith('menu.combo') ? 'cube-outline' : 'restaurant-outline'} size={20} color={c.muted} />
              <View style={{ flex: 1 }}>
                <Txt>{r.text}</Txt>
                <Txt v="small" color="muted">{ago(r.at)}</Txt>
              </View>
              {more && <Ionicons name="chevron-forward" size={18} color={c.muted} />}
            </Card>
          );
        }} />
      <Sheet open={!!open} onClose={() => setOpen(null)} title="What changed">
        {open && (
          <>
            <Txt>{open.text}</Txt>
            <Txt v="small" color="muted">{dayClock(open.at)}</Txt>
            <Txt v="small" color="muted">{ROLE[open.role] ?? open.role}</Txt>
            <Side title="Before" value={open.before} />
            <Side title="After" value={open.after} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}

function Side({ title, value }: { title: string; value: unknown }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Txt v="strong">{title}</Txt>
      <View style={{ borderRadius: radius.md, backgroundColor: c.sunken, padding: space.md }}><Txt v="small" selectable translate="no">{JSON.stringify(value, null, 2)}</Txt></View>
    </View>
  );
}
