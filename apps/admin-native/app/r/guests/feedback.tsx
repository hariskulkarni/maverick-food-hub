import { useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Photos, Stars } from '@/components/guests/parts';
import { ChoiceSheet, Note, Tick } from '@/components/menu/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, IconButton, Row, Screen, Sheet, StatTile, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { label } from '@/lib/support';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

type State = 'PUBLISHED' | 'HIDDEN' | 'FLAGGED';
interface Feedback {
  id: string; foodRating: number | null; overallRating: number | null; comment: string | null; issueTags: string[]; imageUrl: string | null; createdAt: string;
  moderationStatus: State; flagReason: string | null; reply: string | null; order: { id: string; code: string | null };
}
interface Answer { rows: Feedback[]; summary: { count: number; foodCount: number; overallCount: number; avgFood: number | null; avgOverall: number | null; lowFoodCount: number; lowOverallCount: number; tagCounts: Record<string, number> } }
type Filter = State | 'ALL' | 'LOW';
const SORTS = [
  { id: 'newest', label: 'Newest first' }, { id: 'oldest', label: 'Oldest first' }, { id: 'food-asc', label: 'Worst food rating first' }, { id: 'food-desc', label: 'Best food rating first' },
  { id: 'overall-asc', label: 'Worst overall rating first' }, { id: 'overall-desc', label: 'Best overall rating first' },
] as const;
type Sort = (typeof SORTS)[number]['id'];
const HOUR = 3_600_000;
// Whole hours: the address stays the same, so the kept answer is found again.
const since = (days: string) => new Date(Math.floor(Date.now() / HOUR) * HOUR - Number(days) * 24 * HOUR).toISOString();

function sorted(rows: Feedback[], sort: Sort): Feedback[] {
  const [what, way] = sort.split('-');
  const of = (r: Feedback) => (what === 'food' ? r.foodRating : what === 'overall' ? r.overallRating : Date.parse(r.createdAt)) ?? -1;
  return [...rows].sort((a, b) => (sort === 'oldest' || way === 'asc' ? of(a) - of(b) : of(b) - of(a)));
}

export default function FeedbackScreen() {
  const { c } = useTheme();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [sort, setSort] = useState<Sort>('newest');
  const [sorting, setSorting] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [menu, setMenu] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  /** Hide and Show must not reach feedback that left the list. */
  const other = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPicked((p) => p && []); };
  const from = since(days);
  const load = useLoad<Answer>(`/api/admin/feedback?from=${encodeURIComponent(from)}${filter === 'LOW' ? '&lowOnly=1' : ''}`, { everyMs: 30_000, on: 'support' });
  const s = load.data?.summary;
  const all = load.data?.rows;
  const rows = useMemo(() => sorted((all ?? []).filter((r) => filter === 'ALL' || filter === 'LOW' || r.moderationStatus === filter), sort), [all, filter, sort]);
  // Of the ratings given: a skipped one is neither good nor bad.
  const given = s ? s.foodCount + s.overallCount : 0;
  const low = s && given ? Math.round(((s.lowFoodCount + s.lowOverallCount) / given) * 100) : 0;
  const tags = Object.entries(s?.tagCounts ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);

  useQuickActions(picked ? null : [
    { icon: 'swap-vertical', label: 'Change the order', onPress: () => setSorting(true) },
    { icon: 'checkbox', label: 'Choose several', onPress: () => setPicked([]) },
    { icon: 'star', label: 'Google reviews', onPress: () => router.push('/r/guests/reviews') },
  ]);

  async function run(path: string, method: 'PATCH' | 'POST', json: object, said: string) {
    setBusy(true);
    try { await api(path, { method, json }); toast(said); setPicked(null); } catch (e) { toast(saidBy(e), 'danger'); }
    await load.reload();
    setBusy(false);
  }
  async function act(r: Feedback, action: 'hide' | 'unhide' | 'flag') {
    setMenu(null);
    let reason: string | undefined;
    if (action === 'flag') {
      const typed = await ask({ title: 'Flag this feedback?', body: 'Flavrly looks at it. Say what is wrong with it.', yes: 'Flag', reason: { label: 'Reason', max: 500 } });
      if (typed === null) return;
      reason = typed;
    }
    await run(`/api/admin/feedback/${r.id}`, 'PATCH', { action, reason }, action === 'hide' ? 'Hidden' : action === 'unhide' ? 'Shown again' : 'Flagged');
  }
  const bulk = (action: 'hide' | 'unhide') => run('/api/admin/feedback/bulk', 'POST', { ids: picked, action }, action === 'hide' ? 'Hidden' : 'Shown again');

  return (
    <Screen title="Feedback" sub="What guests say after an order" back load={load} scroll={false}
      right={<IconButton icon="swap-vertical" label="Change the order" onPress={() => setSorting(true)} />}
      footer={picked ? (
        <>
          <Txt v="strong">{`${picked.length} chosen`}</Txt>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title="Hide" icon="eye-off-outline" style={{ flex: 1 }} busy={busy} disabled={!picked.length} onPress={() => void bulk('hide')} />
            <Button title="Show" icon="eye-outline" kind="outline" style={{ flex: 1 }} disabled={busy || !picked.length} onPress={() => void bulk('unhide')} />
          </View>
          <Button title="Cancel" kind="plain" disabled={busy} onPress={() => setPicked(null)} />
        </>
      ) : undefined}
      top={<>
        <Chips value={days} onChange={other(setDays)} items={[{ id: '7', label: '7 days' }, { id: '30', label: '30 days' }, { id: '90', label: '90 days' }]} />
        <Chips<Filter> value={filter} onChange={other(setFilter)} items={[{ id: 'ALL', label: 'All' }, { id: 'LOW', label: '2 stars or less' }, { id: 'PUBLISHED', label: 'Published' }, { id: 'HIDDEN', label: 'Hidden' }, { id: 'FLAGGED', label: 'Flagged' }]} />
      </>}>
      <FlashList data={rows} keyExtractor={(r) => r.id} extraData={picked} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={s ? (
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              <StatTile label="Food" value={s.avgFood?.toFixed(1) ?? '—'} icon="restaurant" tone="warning" />
              <StatTile label="Overall" value={s.avgOverall?.toFixed(1) ?? '—'} icon="star" tone="warning" />
              <StatTile label="Feedback" value={String(s.count)} icon="chatbox-ellipses" />
              <StatTile label="Low ratings" value={`${low}%`} icon="alert-circle" tone={low >= 20 ? 'danger' : 'neutral'} />
            </View>
            {tags.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{tags.map(([id, n]) => <Badge key={id} tone="warning" text={`${label(id)}: ${n}`} />)}</View>}
            {s.count > (all?.length ?? 0) && <Txt v="small" color="muted">{`The newest ${all?.length ?? 0} are listed. The numbers count all of them.`}</Txt>}
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="chatbox-ellipses-outline" title="No feedback here" body="Choose a longer time or another filter." />}
        renderItem={({ item: r }) => (
          <Card>
            {picked && <Tick title="Choose" on={picked.includes(r.id)} onPress={() => setPicked(picked.includes(r.id) ? picked.filter((x) => x !== r.id) : [...picked, r.id])} />}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Stars label="Food" n={r.foodRating} />
                <Stars label="Overall" n={r.overallRating} />
              </View>
              {!picked && <IconButton icon="ellipsis-vertical" label={`What to do with the feedback of order ${r.order.code ?? ''}`} onPress={() => setMenu(r)} />}
            </View>
            {r.comment ? <Txt translate="no" selectable>{r.comment}</Txt> : null}
            {r.imageUrl && <Photos label="Photo of the guest" items={[{ url: r.imageUrl }]} />}
            {(r.issueTags.length > 0 || r.moderationStatus !== 'PUBLISHED') && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {r.moderationStatus !== 'PUBLISHED' && <Badge text={r.moderationStatus === 'FLAGGED' ? 'Flagged' : 'Hidden'} tone={r.moderationStatus === 'FLAGGED' ? 'danger' : 'neutral'} icon={r.moderationStatus === 'FLAGGED' ? 'flag' : 'eye-off'} />}
                {r.issueTags.map((x) => <Badge key={x} text={label(x)} tone="warning" />)}
              </View>
            )}
            {r.flagReason ? <Note>{`Flagged: ${r.flagReason}`}</Note> : null}
            {r.reply ? <View style={{ borderLeftWidth: 3, borderLeftColor: c.primary, paddingLeft: space.md }}><Txt v="small" color="muted">Your reply</Txt><Txt translate="no">{r.reply}</Txt></View> : null}
            <Txt v="small" color="muted">{dayClock(r.createdAt)}</Txt>
          </Card>
        )} />
      <ChoiceSheet open={sorting} title="Change the order" value={sort} options={[...SORTS]} onClose={() => setSorting(false)} onChange={(x) => { setSorting(false); setSort(x); }} />
      <Sheet open={!!menu} onClose={() => setMenu(null)} title={`Order ${menu?.order.code ?? ''}`}>
        {menu && (
          <>
            <Row icon="arrow-undo-outline" title={menu.reply ? 'Change your reply' : 'Reply'} sub="Guests can read your reply" onPress={() => { setMenu(null); router.push({ pathname: '/r/guests/feedback-reply', params: { id: menu.id, order: menu.order.code ?? '', comment: menu.comment ?? '', reply: menu.reply ?? '' } }); }} />
            <Row icon={menu.moderationStatus === 'PUBLISHED' ? 'eye-off-outline' : 'eye-outline'} title={menu.moderationStatus === 'PUBLISHED' ? 'Hide from guests' : 'Show to guests'} onPress={() => void act(menu, menu.moderationStatus === 'PUBLISHED' ? 'hide' : 'unhide')} />
            <Row icon="flag-outline" title="Flag" sub="Ask Flavrly to look at it" onPress={() => void act(menu, 'flag')} />
            <Row icon="receipt-outline" title="Open the order" onPress={() => { setMenu(null); router.push(`/r/orders/${menu.order.id}`); }} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}
