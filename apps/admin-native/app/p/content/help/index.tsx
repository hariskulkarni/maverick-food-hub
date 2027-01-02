import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { FormSheet, Note, Pick, Segments } from '@/components/menu/parts';
import { Head, useSteps } from '@/components/people/parts';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Field, Row, Screen, SearchField, Skeleton, StatTile, Txt } from '@/components/ui';
import { AUDIENCES, audienceName, langName, SLUG, type Article, type Audience, type Category } from '@/lib/content-help';
import { dayClock } from '@/lib/format';
import { typedWhole } from '@/lib/menu-rules';
import { useSession } from '@/lib/session';
import { send } from '@/lib/setup';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function HelpPages() {
  const { me } = useSession();
  const [tab, setTab] = useState('articles');
  if (!me?.can.includes('platform:admin')) return <Screen title="Help articles" back><Note>Only a super admin can see this.</Note></Screen>;
  const tabs = <Chips value={tab} onChange={setTab} items={[{ id: 'articles', label: 'Articles' }, { id: 'categories', label: 'Categories' }, { id: 'readers', label: 'Readers' }]} />;
  return tab === 'articles' ? <Articles tabs={tabs} /> : tab === 'categories' ? <Categories tabs={tabs} /> : <Readers tabs={tabs} />;
}

function Articles({ tabs }: { tabs: React.ReactNode }) {
  const router = useRouter();
  const { c } = useTheme();
  const load = useLoad<{ articles: Article[] }>('/api/platform/help/articles');
  const cats = useLoad<{ categories: Category[] }>('/api/platform/help/categories');
  const [q, setQ] = useState('');
  const [state, setState] = useState<'ALL' | 'PUBLISHED' | 'DRAFT'>('ALL');
  const all = load.data?.articles ?? [];
  const find = q.trim().toLowerCase();
  const rows = all.filter((a) => (state === 'ALL' || a.status === state) && (!find || a.title.toLowerCase().includes(find) || a.slug.includes(find) || (a.appArea ?? '').includes(find)));
  return (
    <Screen title="Help articles" back load={load} scroll={false} footer={<Button icon="add" title="Write an article" onPress={() => router.push('/p/content/help/new')} />}
      top={(
        <>
          {tabs}
          <View style={{ paddingHorizontal: space.lg }}><SearchField value={q} onChangeText={setQ} placeholder="Title, address or app area" /></View>
          <Chips value={state} onChange={(v) => setState(v as typeof state)} items={[{ id: 'ALL', label: 'All', count: all.length }, { id: 'PUBLISHED', label: 'Published', count: all.filter((a) => a.status === 'PUBLISHED').length }, { id: 'DRAFT', label: 'Draft', count: all.filter((a) => a.status === 'DRAFT').length }]} />
        </>
      )}>
      <FlashList data={rows} keyExtractor={(a) => a.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListEmptyComponent={<Empty icon="help-buoy-outline" title={all.length ? 'No articles match' : 'No articles yet'} />}
        renderItem={({ item: a }) => {
          const cat = cats.data?.categories.find((x) => x.id === a.categoryId);
          return (
            <Card onPress={() => router.push(`/p/content/help/${a.id}`)} label={`${a.title}, ${a.status === 'PUBLISHED' ? 'Published' : 'Draft'}`}>
              <Txt v="heading" translate="no">{a.title}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><Badge text={a.status === 'PUBLISHED' ? 'Published' : 'Draft'} tone={a.status === 'PUBLISHED' ? 'success' : 'neutral'} /><Badge text={langName(a.language)} />{a.audience.map((x) => <Badge key={x} text={audienceName(x)} />)}</View>
              {cat ? <Txt v="small" color="muted" translate="no">{cat.title}</Txt> : null}
              <Txt v="small" color="muted">{`Version ${a.version}, ${a.viewCount} views, changed ${dayClock(a.updatedAt)}`}</Txt>
            </Card>
          );
        }} />
    </Screen>
  );
}

const NEW_CATEGORY = { slug: '', title: '', description: '', audience: 'RESTAURANT_ADMIN' as Audience, sortOrder: '0' };
function Categories({ tabs }: { tabs: React.ReactNode }) {
  const load = useLoad<{ categories: Category[] }>('/api/platform/help/categories');
  const [open, setOpen] = useState<Category | 'new' | null>(null);
  return (
    <Screen title="Help articles" back load={load} top={tabs} footer={<Button icon="add" title="Add a category" onPress={() => setOpen('new')} />}>
      {load.data?.categories.length === 0 && <Empty icon="albums-outline" title="No categories yet" />}
      {load.data && load.data.categories.length > 0 && <Card>{load.data.categories.map((x) => <Row key={x.id} title={x.title} raw sub={`${x.articleCount ?? 0} · /${x.slug}`} right={<Badge text={audienceName(x.audience)} />} onPress={() => setOpen(x)} />)}</Card>}
      {open && <CategorySheet cat={open === 'new' ? null : open} reload={load.reload} onClose={() => setOpen(null)} />}
    </Screen>
  );
}
function CategorySheet({ cat, reload, onClose }: { cat: Category | null; reload: () => Promise<unknown>; onClose: () => void }) {
  const before = cat ? { slug: cat.slug, title: cat.title, description: cat.description ?? '', audience: cat.audience, sortOrder: String(cat.sortOrder) } : NEW_CATEGORY;
  const [x, setX] = useState(before);
  const steps = useSteps(reload);
  const ok = x.title.trim().length >= 2 && x.slug.trim().length >= 2 && SLUG.test(x.slug.trim());
  const save = async () => {
    const json = { slug: x.slug.trim(), title: x.title.trim(), description: x.description.trim() || null, audience: x.audience, sortOrder: Number(x.sortOrder) || 0 };
    if (await steps.run('save', () => (cat ? send(`/api/platform/help/categories/${cat.id}`, { method: 'PATCH', json }) : send('/api/platform/help/categories', { json })))) { steps.toast('Saved'); onClose(); }
  };
  const remove = async () => {
    if ((await steps.ask({ title: `Delete ${cat!.title}?`, body: `Its ${cat!.articleCount ?? 0} articles stay, without a category.`, yes: 'Delete', danger: true })) === null) return;
    if (await steps.run('delete', () => send(`/api/platform/help/categories/${cat!.id}`, { method: 'DELETE' }))) onClose();
  };
  return (
    <FormSheet open title={cat ? 'Change the category' : 'New category'} dirty={JSON.stringify(x) !== JSON.stringify(before)} busy={!!steps.busy} canSave={ok && JSON.stringify(x) !== JSON.stringify(before)} onSave={() => void save()} onClose={onClose}>
      <Field label="Title" value={x.title} maxLength={100} onChangeText={(title) => setX({ ...x, title })} />
      <Field label="Web address" hint="Small letters and digits, with hyphens between words." value={x.slug} maxLength={80} autoCapitalize="none" autoCorrect={false} onChangeText={(v) => setX({ ...x, slug: v.toLowerCase() })} />
      <Field label="Description" value={x.description} maxLength={300} onChangeText={(description) => setX({ ...x, description })} />
      <Pick label="Who is it for?" value={x.audience} options={AUDIENCES.map((a) => ({ id: a.id, label: a.name }))} onChange={(v) => setX({ ...x, audience: v as Audience })} />
      <Field label="Place in the list" value={x.sortOrder} keyboardType="number-pad" maxLength={5} onChangeText={(v) => setX({ ...x, sortOrder: typedWhole(v) })} />
      {cat && <Button kind="plain" icon="trash-outline" title="Delete this category" disabled={!!steps.busy} onPress={() => void remove()} />}
    </FormSheet>
  );
}

interface Analytics {
  totals: { articles: number; published: number; views: number; feedback: number; helpfulPct: number | null; searches30d: number; zeroResult30d: number };
  articles: { id: string; title: string; language: string; status: string; views: number; yes: number; no: number; helpfulPct: number | null }[];
  topSearches: { query: string; count: number; avgResults: number }[]; zeroResultSearches: { query: string; count: number; lastAt: string }[];
  recentComments: { slug: string; title: string; helpful: boolean; comment: string; createdAt: string }[];
}
function Readers({ tabs }: { tabs: React.ReactNode }) {
  const router = useRouter();
  const [days, setDays] = useState(30);
  const load = useLoad<Analytics>(`/api/platform/help/analytics?days=${days}`);
  const d = load.data;
  const none = (rows: unknown[], text: string) => (rows.length ? null : <Txt color="muted">{text}</Txt>);
  return (
    <Screen title="Help articles" back load={load} top={<>{tabs}<View style={{ paddingHorizontal: space.lg }}><Segments label="Searches of the last" value={days} onChange={setDays} options={[7, 30, 90].map((n) => ({ id: n, label: `${n} days` }))} /></View></>}>
      {!d ? <Skeleton /> : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <StatTile label="Published" value={`${d.totals.published} / ${d.totals.articles}`} icon="document-text" />
            <StatTile label="Views" value={String(d.totals.views)} icon="eye" />
            <StatTile label="Helpful" value={d.totals.helpfulPct === null ? '—' : `${d.totals.helpfulPct}%`} sub={`${d.totals.feedback} answers`} icon="thumbs-up" />
            <StatTile label="Searches" value={String(d.totals.searches30d)} icon="search" />
            <StatTile label="Nothing found" value={String(d.totals.zeroResult30d)} icon="alert-circle" tone={d.totals.zeroResult30d ? 'warning' : undefined} />
          </View>
          <Card>
            <Head>Searched, but nothing found</Head>
            <Txt v="small" color="muted">These are good subjects for new articles.</Txt>
            {none(d.zeroResultSearches, 'No search came back empty in this time.')}
            {d.zeroResultSearches.map((s) => <Row key={s.query} raw title={s.query} sub={dayClock(s.lastAt)} right={<Badge text={`${s.count}×`} />} />)}
          </Card>
          <Card>
            <Head>Most searched</Head>
            {none(d.topSearches, 'No searches in this time.')}
            {d.topSearches.map((s) => <Row key={s.query} title={s.query} raw right={<Badge text={`${s.count}×`} />} sub={`~${s.avgResults}`} />)}
          </Card>
          <Card>
            <Head>Most read</Head>
            {none(d.articles, 'No articles yet')}
            {d.articles.map((a) => (
              <View key={a.id} style={{ gap: 2, paddingVertical: space.xs }}>
                <Txt v="strong" translate="no" onPress={() => router.push(`/p/content/help/${a.id}`)}>{a.title}</Txt>
                <Txt v="small" color="muted">{`${langName(a.language)}, ${a.views} views, ${a.yes} helpful, ${a.no} not helpful`}</Txt>
              </View>
            ))}
          </Card>
          <Card>
            <Head>What readers wrote</Head>
            {none(d.recentComments, 'No comments yet.')}
            {d.recentComments.map((m, i) => <View key={`${m.createdAt}${i}`} style={{ gap: 2, paddingVertical: space.xs }}><Badge text={m.helpful ? 'Helpful' : 'Not helpful'} tone={m.helpful ? 'success' : 'warning'} /><Txt translate="no">{m.comment}</Txt><Txt v="small" color="muted" translate="no">{`${m.title} · ${dayClock(m.createdAt)}`}</Txt></View>)}
          </Card>
        </>
      )}
    </Screen>
  );
}
