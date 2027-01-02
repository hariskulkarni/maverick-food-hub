import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Pick } from '@/components/menu/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, IconButton, Screen, SearchField, Sheet, Txt } from '@/components/ui';
import { ago } from '@/lib/format';
import { useSession } from '@/lib/session';
import { label } from '@/lib/support';
import { filterTickets, PRIORITIES, TICKET_STATUSES, TICKET_TYPES, TONE, type Tickets, type TicketStatus } from '@/lib/support-tickets';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const ALL = { id: 'ALL', label: 'All' };

export default function Support() {
  const { c } = useTheme();
  const router = useRouter();
  const can = useSession().me?.can ?? [];
  const load = useLoad<Tickets>('/api/app/admin/support/tickets', { everyMs: 30_000, on: 'support' });
  const [status, setStatus] = useState<TicketStatus | 'ALL'>('ALL');
  const [priority, setPriority] = useState('ALL');
  const [type, setType] = useState('ALL');
  const [text, setText] = useState('');
  const [filters, setFilters] = useState(false);
  const rows = filterTickets(load.data?.tickets ?? [], { status, priority, type, text });
  const more = priority !== 'ALL' || type !== 'ALL';
  useQuickActions([
    { icon: 'options', label: 'Filter the tickets', onPress: () => setFilters(true) },
    ...(can.includes('riders:read') ? [{ icon: 'bicycle' as const, label: 'Rider support', onPress: () => router.push('/p/support/rider-support') }] : []),
    { icon: 'chatbubbles', label: 'Messages with riders', onPress: () => router.push('/p/support/messages') },
  ]);
  return (
    <Screen title="Support" back load={load} scroll={false} right={<IconButton icon={more ? 'funnel' : 'funnel-outline'} label="Priority and type" onPress={() => setFilters(true)} />}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Message, ticket or order" /></View>
        <Chips<TicketStatus | 'ALL'> value={status} onChange={setStatus} items={[{ id: 'ALL', label: 'All' }, ...TICKET_STATUSES.map((id) => ({ id, label: label(id), count: load.data?.stats[id] }))]} />
      </>}>
      <FlashList data={rows} keyExtractor={(t) => t.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="help-buoy-outline" title="No tickets match" body="Choose another status or clear the filters." />}
        renderItem={({ item: t }) => (
          <Card onPress={() => router.push(`/p/support/${t.id}`)} label={t.message}>
            <Txt v="strong">{label(t.type)}</Txt>
            <Txt translate="no" numberOfLines={2}>{t.message}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Badge text={label(t.status)} tone={TONE[t.status]} />
              {(t.priority === 'HIGH' || t.priority === 'URGENT') && <Badge text={label(t.priority)} tone="danger" icon="alert-circle" />}
              {t.orderCode && <Badge text={`Order ${t.orderCode}`} icon="receipt-outline" />}
            </View>
            <Txt v="small" color="muted">{ago(t.createdAt)}</Txt>
          </Card>
        )} />
      <Sheet open={filters} onClose={() => setFilters(false)} title="Filter the tickets">
        <Pick label="Priority" value={priority} onChange={setPriority} options={[ALL, ...PRIORITIES.map((id) => ({ id, label: label(id) }))]} />
        <Pick label="Type" value={type} onChange={setType} options={[ALL, ...TICKET_TYPES.map((id) => ({ id, label: label(id) }))]} />
        {more && <Button kind="plain" title="Clear the filters" onPress={() => { setPriority('ALL'); setType('ALL'); }} />}
      </Sheet>
    </Screen>
  );
}
