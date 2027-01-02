import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Stars } from '@/components/guests/parts';
import { ReplyBadge, seenReview, type ReplyState, type Review, type Reviews } from '@/components/guests/reviews';
import { Note } from '@/components/menu/parts';
import { useDebounced } from '@/components/platform/hooks';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, IconButton, Screen, SearchField, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { ago } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

type Filter = '' | 'OVERDUE' | ReplyState;
type Item = { kind: 'head'; id: string; text: string } | { kind: 'review'; id: string; r: Review };

/** The website falls back from the Business Profile link to the Places quick connection. */
async function syncReviews(): Promise<{ synced: number; created: number }> {
  try { return await api('/api/admin/reviews/sync', { method: 'POST', timeoutMs: 60_000 }); } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409) throw e;
    return api('/api/admin/reviews/places/sync', { method: 'POST', timeoutMs: 60_000 });
  }
}

export default function ReviewList() {
  const { c } = useTheme();
  const router = useRouter();
  const { toast } = useFeedback();
  const p = useLocalSearchParams<{ overdue?: string }>();
  const [rating, setRating] = useState('');
  const [filter, setFilter] = useState<Filter>(p.overdue === '1' ? 'OVERDUE' : '');
  const [text, setText] = useState('');
  const q = useDebounced(text).trim();
  const query = new URLSearchParams({ ...(rating && { rating }), ...(filter === 'OVERDUE' ? { overdue: '1' } : filter && { state: filter }), ...(q && { q }) }).toString();
  const load = useLoad<Reviews>(`/api/admin/reviews?${query}`);
  const [further, setFurther] = useState<{ query: string; rows: Review[]; cursor: string | null } | null>(null);
  const [busy, setBusy] = useState<'sync' | 'more' | null>(null);
  const [notConnected, setNotConnected] = useState(false);
  const seen = seenReview.useValue();

  const more = further?.query === query ? further : null;
  const first = load.data?.reviews ?? [];
  const cursor = more ? more.cursor : load.data?.nextCursor;
  const rows = [...first, ...(more?.rows ?? []).filter((x) => !first.some((f) => f.id === x.id)).map((x) => (x.id === seen?.id ? seen : x))];
  const drafts = rows.filter((r) => r.reply?.state === 'PENDING_APPROVAL');
  const others = rows.filter((r) => r.reply?.state !== 'PENDING_APPROVAL');
  const items: Item[] = [
    ...(drafts.length ? [{ kind: 'head' as const, id: 'drafts', text: 'Drafts waiting for you' }, ...drafts.map((r) => ({ kind: 'review' as const, id: r.id, r }))] : []),
    ...(drafts.length && others.length ? [{ kind: 'head' as const, id: 'all', text: 'All reviews' }] : []),
    ...others.map((r) => ({ kind: 'review' as const, id: r.id, r })),
  ];

  async function sync() {
    setBusy('sync');
    setNotConnected(false);
    try {
      const d = await syncReviews();
      toast(`${d.synced} reviews read from Google, ${d.created} new`);
      setFurther(null);
      await load.reload();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setNotConnected(true); else toast(saidBy(e), 'danger');
    } finally { setBusy(null); }
  }
  async function loadMore() {
    if (!cursor || busy) return;
    setBusy('more');
    try {
      const d = await api<Reviews>(`/api/admin/reviews?${query}${query ? '&' : ''}cursor=${encodeURIComponent(cursor)}`);
      setFurther({ query, rows: [...(more?.rows ?? []), ...d.reviews], cursor: d.nextCursor });
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }

  useQuickActions([
    { icon: 'sync', label: 'Read new reviews from Google', onPress: () => void sync() },
    { icon: 'stats-chart', label: 'Review insights', onPress: () => router.push('/r/guests/reviews/insights') },
    { icon: 'heart', label: 'Service recovery', onPress: () => router.push('/r/guests/reviews/recovery') },
    { icon: 'qr-code', label: 'Review QR kit', onPress: () => router.push('/r/guests/reviews/kit') },
  ]);

  return (
    <Screen title="Google reviews" back load={load} scroll={false}
      right={busy === 'sync' ? <Badge text="Reading…" tone="info" /> : <IconButton icon="sync" label="Read new reviews from Google" onPress={() => void sync()} />}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Reviewer or text" /></View>
        <Chips<Filter> value={filter} onChange={setFilter} items={[{ id: '', label: 'All' }, { id: 'PENDING_APPROVAL', label: 'Waiting for you' }, { id: 'OVERDUE', label: `Overdue (over ${load.data?.slaHours ?? 24} h)` }, { id: 'DRAFT', label: 'Saved drafts' }, { id: 'POSTED', label: 'Posted' }, { id: 'FAILED', label: 'Failed' }, { id: 'SKIPPED', label: 'Skipped' }]} />
        <Chips<string> value={rating} onChange={setRating} items={[{ id: '', label: 'Every rating' }, ...['5', '4', '3', '2', '1'].map((id) => ({ id, label: `${id} ★` }))]} />
      </>}>
      <FlashList data={items} keyExtractor={(i) => i.id} getItemType={(i) => i.kind} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={() => { setFurther(null); void load.refresh(); }} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={notConnected ? <View style={{ paddingBottom: space.md }}><Note>Google is not connected yet. Connect it in the settings of the restaurant, under Reviews.</Note></View> : null}
        ListEmptyComponent={query ? <Empty icon="star-outline" title="No reviews match" body="Clear a filter to see more reviews." /> : <Empty icon="star-outline" title="No reviews yet" body="Connect Google in the settings of the restaurant, then read the reviews here." action={<Button icon="sync" title="Read reviews from Google" busy={busy === 'sync'} onPress={() => void sync()} />} />}
        ListFooterComponent={cursor ? <Button kind="outline" title="Load more reviews" busy={busy === 'more'} onPress={() => void loadMore()} style={{ marginTop: space.md }} /> : null}
        renderItem={({ item: i }) => i.kind === 'head' ? <Txt v="heading" accessibilityRole="header">{i.text}</Txt> : (
          <Card onPress={() => router.push(`/r/guests/reviews/${i.r.id}`)} label={`Review of ${i.r.reviewerName ?? 'Anonymous'}, ${i.r.rating} out of 5 stars`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              {i.r.reviewerName ? <Txt v="heading" translate="no" style={{ flex: 1 }}>{i.r.reviewerName}</Txt> : <Txt v="heading" style={{ flex: 1 }}>Anonymous</Txt>}
              <Txt v="small" color="muted">{ago(i.r.reviewCreatedAt)}</Txt>
            </View>
            <Stars n={i.r.rating} />
            {i.r.comment ? <Txt translate="no" numberOfLines={4}>{i.r.comment}</Txt> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <ReplyBadge r={i.r} />
              {i.r.overdue && <Badge text="Overdue" tone="danger" icon="time-outline" />}
            </View>
          </Card>
        )} />
    </Screen>
  );
}
