import { useEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Badge, Card, Chips, Empty, Screen, SearchField, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { CHANNEL, MESSAGE_STATUS, type Channel, type Message } from '@/lib/integrations';
import { useSession } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

function MessageRow({ m }: { m: Message }) {
  const [open, setOpen] = useState(false);
  const state = MESSAGE_STATUS[m.status];
  return (
    <Card onPress={() => setOpen(!open)} label={`${m.subject || CHANNEL[m.channel]}, ${state.text}, ${dayClock(m.createdAt)}`}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><Badge text={state.text} tone={state.tone} /><Badge text={CHANNEL[m.channel]} /></View>
      {m.subject ? <Txt v="strong" translate="no">{m.subject}</Txt> : null}
      <Txt v="small" color="muted" translate="no">{m.user?.name ? `${m.to}, ${m.user.name}` : m.to}</Txt>
      <Txt v="small" translate="no" numberOfLines={open ? undefined : 2}>{m.body}</Txt>
      <Txt v="small" color="muted">{dayClock(m.createdAt)}</Txt>
      {open && m.sentAt ? <Txt v="small" color="muted">{`Sent: ${dayClock(m.sentAt)}`}</Txt> : null}
      {open && m.template ? <Txt v="small" color="muted" translate="no">{m.template}</Txt> : null}
      {m.error ? <Txt v="small" color="danger">{m.error}</Txt> : null}
    </Card>
  );
}

export default function Messages() {
  const { c } = useTheme();
  const { me } = useSession();
  const [status, setStatus] = useState<'ALL' | Message['status']>('ALL');
  const [channel, setChannel] = useState<'ALL' | Channel>('ALL');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 400); return () => clearTimeout(t); }, [typed]);
  // The server does not read `restaurant`: it keeps the kept answers of two restaurants apart.
  const query = new URLSearchParams({ limit: '100', ...(channel === 'ALL' ? {} : { channel }), ...(status === 'ALL' ? {} : { status }), ...(q ? { q } : {}), restaurant: me?.activeRestaurantId ?? '' });
  const load = useLoad<Message[]>(`/api/admin/notifications?${query}`, { everyMs: 30_000, on: 'messages' });
  return (
    <Screen title="Sent messages" sub="The newest 100" back load={load} scroll={false}
      top={
        <>
          <View style={{ paddingHorizontal: space.lg }}><SearchField value={typed} onChangeText={setTyped} placeholder="Number, email or title" /></View>
          <Chips value={status} onChange={setStatus} items={[{ id: 'ALL', label: 'All' }, { id: 'FAILED', label: 'Failed' }, { id: 'QUEUED', label: 'Waiting' }, { id: 'SENT', label: 'Sent' }]} />
          <Chips value={channel} onChange={setChannel} items={[{ id: 'ALL', label: 'Every kind' }, ...(Object.keys(CHANNEL) as Channel[]).map((id) => ({ id, label: CHANNEL[id] }))]} />
        </>
      }>
      <FlashList data={load.data ?? []} keyExtractor={(m) => m.id} contentContainerStyle={{ padding: space.lg }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="chatbubbles-outline" title="No messages here" body="Change the filters or the search." />}
        renderItem={({ item }) => <MessageRow m={item} />} />
    </Screen>
  );
}
