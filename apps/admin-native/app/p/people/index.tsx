import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { ChoiceSheet } from '@/components/menu/parts';
import { big, Head, RoleBadge, useCsv, Wrap } from '@/components/people/parts';
import { PERIODS, personLook, ROLE, roleLabel } from '@/components/people/rules';
import { useDebounced, useKept } from '@/components/platform/hooks';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, IconButton, Screen, SearchField, Sheet, StatTile, Txt } from '@/components/ui';
import { day, dayClock } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Person { id: string; name: string | null; email: string | null; phone: string | null; role: string; createdAt: string; suspendedAt: string | null; deletedAt: string | null; _count: { orders: number } }
interface List { users: Person[]; matching: number; total: number; byRole: Record<string, number> }
const STEP = 50;
const STATES = [{ id: '', label: 'Every state' }, { id: 'suspended', label: 'Suspended' }, { id: 'deleted', label: 'Deleted' }];

export default function People() {
  const { c } = useTheme();
  const router = useRouter();
  const csv = useCsv();
  const p = useLocalSearchParams<{ role?: string; q?: string; state?: string }>();
  const [role, setRole] = useState(p.role ?? '');
  const [state, setState] = useState(p.state ?? '');
  const [period, setPeriod] = useState('all');
  const [text, setText] = useState(p.q ?? '');
  const [take, setTake] = useState(STEP);
  const [open, setOpen] = useState<'filters' | 'period' | null>(null);
  const q = useDebounced(text).trim();
  const load = useKept(useLoad<List>(`/api/app/admin/people/users?${new URLSearchParams({ role, state, period, q, take: String(take) })}`, { everyMs: 60_000 }));
  const d = load.data;
  const rows = d?.users ?? [];
  const n = (...roles: string[]) => roles.reduce((s, r) => s + (d?.byRole[r] ?? 0), 0);
  // A new filter starts at the top of the list again.
  const pick = (set: (v: string) => void) => (v: string) => { set(v); setTake(STEP); };
  const share = () => void csv('users', [
    ['ID', 'Name', 'Email', 'Phone', 'Role', 'Status', 'Joined', 'Orders'],
    ...rows.map((u) => [u.id, u.name, u.email, u.phone, u.role, personLook(u).label, dayClock(u.createdAt), u._count.orders]),
  ]);

  useQuickActions([
    { icon: 'shield-half', label: 'Platform team', onPress: () => router.navigate('/p/people/team') },
    { icon: 'flask', label: 'Test accounts', onPress: () => router.navigate('/p/people/test-accounts') },
    { icon: 'ban', label: 'Suspended people', onPress: () => { setText(''); setRole(''); pick(setState)('suspended'); } },
    { icon: 'share', label: 'Share this list', onPress: share },
  ]);

  return (
    <Screen title="People" sub="Customers, restaurant staff, riders and admins" back load={load} scroll={false}
      right={<IconButton icon="options" label="Filters" dot={!!state || period !== 'all'} onPress={() => setOpen('filters')} />}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={pick(setText)} placeholder="Name, email or phone" /></View>
        <Chips<string> value={role} onChange={pick(setRole)} items={[{ id: '', label: 'All', count: d?.total }, ...Object.entries(ROLE).map(([id, r]) => ({ id, label: r.label, count: d && (d.byRole[id] ?? 0) }))]} />
      </>}>
      <FlashList data={rows} keyExtractor={(u) => u.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={d ? (
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            {!role && !q && !state && period === 'all' && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                <StatTile label="Total people" value={d.total.toLocaleString('en-IN')} icon="people" tone="primary" />
                <StatTile label="Customers" value={n('CUSTOMER').toLocaleString('en-IN')} icon="bag-handle" tone="success" />
                <StatTile label="Riders" value={n('RIDER').toLocaleString('en-IN')} icon="bicycle" tone="warning" />
                <StatTile label="Restaurant staff" value={n('ADMIN', 'KITCHEN').toLocaleString('en-IN')} icon="restaurant" tone="primary" />
                <StatTile label="Super admins" value={n('SUPER_ADMIN').toLocaleString('en-IN')} icon="shield" tone="danger" />
              </View>
            )}
            <Txt v="small" color="muted">{`${rows.length} of ${d.matching} people`}</Txt>
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="people-outline" title="Nobody matches" body="Try another name, role or state." />}
        ListFooterComponent={d && rows.length < d.matching && take < 5000 ? <Button kind="outline" title="Show more" busy={load.busy} style={{ marginTop: space.md }} onPress={() => setTake(take + STEP)} /> : null}
        renderItem={({ item: u }) => {
          const look = personLook(u);
          const name = u.name || u.email || u.phone || 'No name';
          return (
            <Card onPress={() => router.push(`/p/people/${u.id}`)} label={`${name}, ${roleLabel(u.role)}, ${look.label}`}>
              <Txt v="heading" translate="no">{name}</Txt>
              <Wrap><RoleBadge role={u.role} />{look.label !== 'Active' && <Badge text={look.label} tone={look.tone} icon="ban" />}</Wrap>
              {[u.phone, u.email].filter((x) => x && x !== name).map((x) => <Txt key={x} v="small" color="muted" translate="no">{x}</Txt>)}
              <Txt v="small" color="muted">{`Joined ${day(u.createdAt)}, ${u._count.orders} orders`}</Txt>
            </Card>
          );
        }} />
      <Sheet open={open === 'filters'} onClose={() => setOpen(null)} title="Filters">
        <Head>Status</Head>
        <View style={{ marginHorizontal: -space.lg }}><Chips<string> value={state} onChange={pick(setState)} items={STATES} /></View>
        <Head>Joined</Head>
        <Button kind="outline" icon="calendar" title={PERIODS.find((x) => x.id === period)!.label} onPress={() => setOpen('period')} />
        <Button title="Show the list" onPress={() => setOpen(null)} />
        {(state || period !== 'all') && <Button kind="plain" style={big} title="Clear the filters" onPress={() => { setPeriod('all'); pick(setState)(''); setOpen(null); }} />}
      </Sheet>
      <ChoiceSheet open={open === 'period'} title="Joined" value={period} options={PERIODS} onClose={() => setOpen('filters')} onChange={(v) => { pick(setPeriod)(v); setOpen('filters'); }} />
    </Screen>
  );
}
