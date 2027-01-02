import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { TextEditor } from '@/components/content/text-editor';
import { TextView } from '@/components/content/text-view';
import { Note, Pick, Ticks, useUnsaved } from '@/components/menu/parts';
import { useSteps } from '@/components/people/parts';
import { Badge, Button, Card, Empty, Field, Screen, Txt } from '@/components/ui';
import { articleBody, articleDraft, articleProblem, AUDIENCES, audienceName, LANGS, NEW_ARTICLE, type Article, type ArticleDraft, type Audience, type Category, type Lang, type Version } from '@/lib/content-help';
import { parseHelpMarkdown, safeHref } from '@/lib/content-markdown';
import { dayClock } from '@/lib/format';
import { typedWhole } from '@/lib/menu-rules';
import { useSession } from '@/lib/session';
import { send } from '@/lib/setup';
import { brandAddress } from '@/lib/setup-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

/** `id` is "new" for a new article. */
export default function ArticlePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSession();
  const allowed = !!me?.can.includes('platform:admin');
  const load = useLoad<{ article: Article }>(allowed && id !== 'new' ? `/api/platform/help/articles/${id}` : null);
  if (!allowed) return <Screen title="Help article" back><Note>Only a super admin can see this.</Note></Screen>;
  if (id === 'new') return <Editor first={null} reload={async () => {}} />;
  return load.data ? <Editor first={load.data.article} reload={load.reload} /> : <Screen title="Help article" back load={load} />;
}

function Editor({ first, reload }: { first: Article | null; reload: () => Promise<unknown> }) {
  const router = useRouter();
  const [saved, setSaved] = useState(first);
  const [d, setD] = useState<ArticleDraft>(first ? articleDraft(first) : NEW_ARTICLE);
  const [note, setNote] = useState('');
  const [view, setView] = useState<'form' | 'body' | 'see' | 'history'>('form');
  const cats = useLoad<{ categories: Category[] }>('/api/platform/help/categories');
  const steps = useSteps();
  const live = saved?.status === 'PUBLISHED';
  const dirty = JSON.stringify(d) !== JSON.stringify(saved ? articleDraft(saved) : NEW_ARTICLE);
  const leaving = useUnsaved(dirty, view === 'form' ? null : () => setView('form'));
  const set = (x: Partial<ArticleDraft>) => setD((old) => ({ ...old, ...x }));
  const wrong = articleProblem(d);
  const took = (a: Article) => { setSaved(a); setD(articleDraft(a)); setNote(''); void reload(); };

  /** Saves, and then shows or hides it when `publish` says so. */
  const save = async (publish?: boolean) => {
    if (live && publish !== false && (await steps.ask({ title: 'Save the published article?', body: 'Readers see the new text at once. The old one stays in the history.', yes: 'Save and show it' })) === null) return;
    if (!live && publish && (await steps.ask({ title: `Publish ${d.title.trim()}?`, body: `These readers can find it at once: ${d.audience.map(audienceName).join(', ')}.`, yes: 'Publish' })) === null) return;
    if (live && publish === false && (await steps.ask({ title: 'Take it offline?', body: 'Readers can no longer find it. You can publish it again later.', yes: 'Take it offline', danger: true })) === null) return;
    await steps.run('save', async () => {
      let a = saved;
      if (!a) a = (await send<{ article: Article }>('/api/platform/help/articles', { json: { ...articleBody(d), publish: !!publish } })).article;
      else if (dirty || note.trim()) a = (await send<{ article: Article }>(`/api/platform/help/articles/${a.id}`, { method: 'PATCH', json: { ...articleBody(d), note: note.trim() || undefined } })).article;
      took(a);
      if (publish !== undefined && (a.status === 'PUBLISHED') !== publish) { a = (await send<{ article: Article }>(`/api/platform/help/articles/${a.id}/publish`, { json: { published: publish } })).article; took(a); }
      steps.toast(a.status === 'PUBLISHED' ? 'Saved and published' : 'Saved as a draft');
    });
  };
  const remove = async () => {
    if ((await steps.ask({ title: `Delete ${saved!.title}?`, body: 'Its history and the answers of readers are deleted too. This cannot be undone.', yes: 'Delete', danger: true })) === null) return;
    if (await steps.run('delete', () => send(`/api/platform/help/articles/${saved!.id}`, { method: 'DELETE' }))) { steps.toast('Deleted'); leaving(() => router.back()); }
  };

  if (view === 'body') return (
    <TextEditor title="Text of the article" value={d.body} max={50_000} marks={['h2', 'h3', 'bold', 'italic', 'ul', 'ol', 'note', 'code']} blocks={parseHelpMarkdown} onChange={(body) => set({ body })} onClose={() => setView('form')}
      link={(h) => (safeHref(h) ? null : 'Use https://…, /page, tel:, mailto: or help:address-of-an-article.')} linkHint="https://… or help:address-of-an-article" />
  );
  if (view === 'see') return (
    <Screen title="What readers see" footer={<Button title="Back to the form" icon="arrow-back" onPress={() => setView('form')} />}>
      <Txt v="title" translate="no">{d.title}</Txt>
      <Txt color="muted" translate="no">{d.summary}</Txt>
      <TextView blocks={parseHelpMarkdown(d.body)} />
    </Screen>
  );
  if (view === 'history' && saved) return <History article={saved} dirty={dirty} onClose={() => setView('form')} onRestored={(a) => { took(a); setView('form'); }} />;
  return (
    <Screen title={saved ? saved.title : 'New article'} back footer={(
      <>
        {wrong && (dirty || !saved) ? <Txt v="small" color="muted">{wrong}</Txt> : null}
        {live ? <Button icon="checkmark" title="Save" busy={steps.busy === 'save'} disabled={!!wrong || !(dirty || note.trim())} onPress={() => void save()} />
          : <View style={{ flexDirection: 'row', gap: space.sm }}><Button kind="outline" title="Save draft" style={{ flex: 1 }} busy={steps.busy === 'save'} disabled={!!wrong || !(dirty || note.trim())} onPress={() => void save()} /><Button icon="earth" title="Publish" style={{ flex: 1 }} disabled={!!wrong || !!steps.busy} onPress={() => void save(true)} /></View>}
      </>
    )}>
      {saved && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><Badge text={live ? 'Published' : 'Draft'} tone={live ? 'success' : 'neutral'} /><Badge text={`Version ${saved.version}`} /></View>}
      <Card>
        <Field label="Title" value={d.title} maxLength={200} onChangeText={(title) => set({ title, ...(!saved && (!d.slug || d.slug === brandAddress(d.title)) ? { slug: brandAddress(title) } : {}) })} />
        <Field label="Summary" hint="Shown in lists and in the search." value={d.summary} maxLength={300} multiline onChangeText={(summary) => set({ summary })} />
        <Txt v="small">Text</Txt>
        <Txt numberOfLines={4} color="muted" translate="no">{d.body.trim() || '—'}</Txt>
        <Button kind="soft" icon="create-outline" title="Write the text" onPress={() => setView('body')} />
        <Button kind="outline" icon="eye-outline" title="See it as a reader" disabled={!d.body.trim()} onPress={() => setView('see')} />
      </Card>
      <Card>
        <Ticks label="Who is it for?" options={AUDIENCES} value={d.audience} onChange={(v) => set({ audience: v as Audience[] })} />
        <Pick label="Language" value={d.language} options={LANGS} onChange={(v) => set({ language: v as Lang })} />
        <Pick label="Category" value={d.categoryId || 'none'} onChange={(v) => set({ categoryId: v === 'none' ? '' : v })} options={[{ id: 'none', label: 'No category' }, ...(cats.data?.categories ?? []).map((x) => ({ id: x.id, label: x.title, raw: true, sub: audienceName(x.audience) }))]} />
      </Card>
      <Card>
        <Field label="Web address" hint="Small letters and digits, with hyphens between words." value={d.slug} maxLength={80} autoCapitalize="none" autoCorrect={false} onChangeText={(v) => set({ slug: v.toLowerCase().replace(/\s+/g, '-') })} />
        <Field label="App area" hint="The screen that opens this article, for example admin.orders." value={d.appArea} maxLength={60} autoCapitalize="none" autoCorrect={false} onChangeText={(appArea) => set({ appArea })} />
        <Field label="Tags" hint="With commas between them." value={d.tags} autoCapitalize="none" onChangeText={(tags) => set({ tags })} />
        <Field label="Related articles" hint="Their web addresses, with commas between them." value={d.relatedSlugs} autoCapitalize="none" autoCorrect={false} onChangeText={(relatedSlugs) => set({ relatedSlugs })} />
        <Field label="Place in the list" value={d.sortOrder} keyboardType="number-pad" maxLength={5} onChangeText={(v) => set({ sortOrder: typedWhole(v) })} />
      </Card>
      {saved && (
        <Card>
          <Field label="What did you change?" hint="Kept in the history." value={note} maxLength={200} onChangeText={setNote} />
          <Button kind="outline" icon="time-outline" title="History" onPress={() => setView('history')} />
          {live && <Button kind="outline" icon="eye-off-outline" title="Take it offline" disabled={!!steps.busy || !!wrong} onPress={() => void save(false)} />}
          <Button kind="plain" icon="trash-outline" title="Delete the article" busy={steps.busy === 'delete'} disabled={!!steps.busy} onPress={() => void remove()} />
        </Card>
      )}
    </Screen>
  );
}

function History({ article, dirty, onClose, onRestored }: { article: Article; dirty: boolean; onClose: () => void; onRestored: (a: Article) => void }) {
  const load = useLoad<{ versions: Version[] }>(`/api/platform/help/articles/${article.id}/versions`);
  const steps = useSteps();
  const [open, setOpen] = useState<string | null>(null);
  const restore = async (v: Version) => {
    const body = [article.status === 'PUBLISHED' ? 'Readers see it at once.' : '', dirty ? 'What you changed and did not save is lost.' : '', 'It is saved as a new version, and the others stay.'].filter(Boolean).join(' ');
    if ((await steps.ask({ title: `Go back to version ${v.version}?`, body, yes: 'Go back to it', danger: dirty })) === null) return;
    await steps.run(v.id, async () => { onRestored((await send<{ article: Article }>(`/api/platform/help/articles/${article.id}/versions/${v.id}/restore`, { method: 'POST' })).article); steps.toast('Restored'); });
  };
  return (
    <Screen title="History" load={load} footer={<Button title="Back to the form" icon="arrow-back" onPress={onClose} />}>
      {load.data?.versions.length === 0 && <Empty icon="time-outline" title="No versions yet" />}
      {load.data?.versions.map((v) => (
        <Card key={v.id}>
          <Txt v="strong">{`Version ${v.version}`}</Txt>
          {v.version === article.version && <Badge text="This is the one now" tone="success" />}
          {v.note ? <Txt translate="no">{v.note}</Txt> : null}
          <Txt v="small" color="muted" translate="no">{[v.authorName, dayClock(v.createdAt)].filter(Boolean).join(' · ')}</Txt>
          {open === v.id && <View style={{ gap: space.md }}><Txt v="title" translate="no">{v.title}</Txt><Txt color="muted" translate="no">{v.summary}</Txt><TextView blocks={parseHelpMarkdown(v.body)} /></View>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button small style={{ minHeight: 48 }} kind="soft" title={open === v.id ? 'Close' : 'Read it'} onPress={() => setOpen(open === v.id ? null : v.id)} />
            {v.version !== article.version && <Button small style={{ minHeight: 48 }} kind="outline" icon="arrow-undo" title="Go back to it" busy={steps.busy === v.id} disabled={!!steps.busy} onPress={() => void restore(v)} />}
          </View>
        </Card>
      ))}
    </Screen>
  );
}
