/** Messages with riders, for a restaurant and for the platform: the same two screens over two sets of routes. */
import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Chat } from './chat';
import { call } from '@/components/riders/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Chips, Empty, IconButton, Row, Screen, SearchField } from '@/components/ui';
import { api } from '@/lib/api';
import { ago } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Who { id: string; name: string | null; phone: string | null }
interface Message { id: string; sender: 'RIDER' | 'ADMIN' | 'SUPER_ADMIN'; senderName: string | null; body: string; createdAt: string; readByRider: boolean }
interface Conversation { id: string; riderId: string; lastMessageAt: string; unreadCount: number; lastMessage: { body: string; sender: Message['sender'] } | null; messages: Message[]; rider: Who | null }
interface Inbox { conversations: Conversation[]; riders: (Who & { isOnline: boolean })[] }
export interface Side { api: '/api/admin/messages' | '/api/platform/messages'; to: '/r/guests/messages' | '/p/support/messages'; canWrite: boolean }

const has = (q: string, ...of: (string | null | undefined)[]) => of.some((x) => x?.toLowerCase().includes(q));

export function MessageList({ side }: { side: Side }) {
  const { c } = useTheme();
  const router = useRouter();
  const load = useLoad<Inbox>(side.api, { everyMs: 15_000, on: 'messages' });
  const [view, setView] = useState<'chats' | 'riders'>('chats');
  const [text, setText] = useState('');
  const q = text.trim().toLowerCase();
  const chats = (load.data?.conversations ?? []).filter((x) => !q || has(q, x.rider?.name, x.rider?.phone));
  const riders = (load.data?.riders ?? []).filter((r) => !q || has(q, r.name, r.phone));
  const unread = (load.data?.conversations ?? []).reduce((n, x) => n + (x.unreadCount > 0 ? 1 : 0), 0);

  const openRider = (r: Who) => {
    const known = load.data?.conversations.find((x) => x.riderId === r.id);
    router.push({ pathname: `${side.to}/[id]`, params: known ? { id: known.id } : { id: 'new', rider: r.id, name: r.name ?? '', phone: r.phone ?? '' } });
  };
  useQuickActions(side.canWrite && view === 'chats' ? [{ icon: 'create', label: 'Write to a rider', onPress: () => setView('riders') }] : null);

  return (
    <Screen title="Messages" sub="With riders" back load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Rider name or phone" /></View>
        <Chips value={view} onChange={setView} items={[{ id: 'chats', label: 'Conversations', count: unread || undefined }, { id: 'riders', label: 'All riders' }]} />
      </>}>
      {view === 'chats' ? (
        <FlashList data={chats} keyExtractor={(x) => x.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: QUICK_SPACE }}
          refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
          ListEmptyComponent={<Empty icon="chatbubbles-outline" title={q ? 'No rider matches' : 'No conversations yet'} body={q ? undefined : 'Choose a rider under All riders to write the first message.'} />}
          renderItem={({ item: x }) => (
            <Row raw icon={x.unreadCount ? 'chatbubble-ellipses' : 'chatbubble-outline'} tone={x.unreadCount ? 'primary' : 'neutral'} title={x.rider?.name ?? x.rider?.phone ?? '—'} sub={x.lastMessage?.body.replace(/\s+/g, ' ').slice(0, 90)}
              right={<View style={{ alignItems: 'flex-end', gap: 2 }}>{x.unreadCount > 0 && <Badge tone="primary" text={`${x.unreadCount} new`} />}<Badge text={ago(x.lastMessageAt)} /></View>}
              onPress={() => router.push({ pathname: `${side.to}/[id]`, params: { id: x.id } })} />
          )} />
      ) : (
        <FlashList data={riders} keyExtractor={(r) => r.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: QUICK_SPACE }}
          refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
          ListEmptyComponent={<Empty icon="bicycle-outline" title={q ? 'No rider matches' : 'No riders yet'} />}
          renderItem={({ item: r }) => <Row raw icon="bicycle-outline" title={r.name ?? '—'} sub={r.phone ?? undefined} right={<Badge text={r.isOnline ? 'Online' : 'Offline'} tone={r.isOnline ? 'success' : 'neutral'} />} onPress={() => openRider(r)} />} />
      )}
    </Screen>
  );
}

export function MessageThread({ side }: { side: Side }) {
  const p = useLocalSearchParams<{ id: string; rider?: string; name?: string; phone?: string }>();
  const router = useRouter();
  const fresh = p.id === 'new';
  const load = useLoad<{ conversation: Conversation }>(fresh ? null : `${side.api}/${p.id}`, { everyMs: 4000, on: 'messages' });
  const talk = load.data?.conversation;
  const name = talk?.rider?.name ?? (p.name || null);
  const phone = talk?.rider?.phone ?? (p.phone || null);

  async function send(body: string) {
    if (fresh) {
      const r = await api<{ conversation: Conversation }>(side.api, { json: { riderId: p.rider, body } });
      router.replace({ pathname: `${side.to}/[id]`, params: { id: r.conversation.id } });
      return;
    }
    const r = await api<{ conversation: Conversation }>(`${side.api}/${p.id}`, { json: { body } });
    load.mutate(() => r);
  }

  return (
    <Chat title={name ?? phone ?? 'Rider'} sub={name ? phone ?? undefined : undefined} load={fresh ? undefined : load} draft={`${side.api}/${fresh ? p.rider : p.id}`}
      right={phone ? <IconButton icon="call-outline" label="Call the rider" onPress={() => call(phone)} /> : undefined}
      messages={(talk?.messages ?? []).map((m) => ({ id: m.id, mine: m.sender !== 'RIDER', author: m.sender === 'RIDER' ? null : m.senderName, body: m.body, at: m.createdAt, seen: m.readByRider }))}
      placeholder="Message to the rider" send={send} readOnly={side.canWrite ? undefined : 'Your account can read these messages, not write.'} empty="Nothing is sent until you press Send." />
  );
}
