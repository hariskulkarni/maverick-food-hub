import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MediaField } from '@/components/content/media-field';
import { TextEditor } from '@/components/content/text-editor';
import { Note, Pick, Segments, useUnsaved } from '@/components/menu/parts';
import { Head, useSteps } from '@/components/people/parts';
import { DragList } from '@/components/setup/drag-list';
import { Badge, Button, Card, Field, Screen, Toggle, Txt } from '@/components/ui';
import { parseLesson } from '@/lib/content-markdown';
import {
  categoriesFor, categoryName, KINDS, learnerName, LEARNERS, lessonProblem, moduleBody, moduleDraft, moduleProblem, newLesson, newQuestion, questionProblem, withoutOption, type Kind, type LessonDraft, type Module, type ModuleDraft, type QuestionDraft,
} from '@/lib/content-training';
import { day } from '@/lib/format';
import { moved, typedWhole } from '@/lib/menu-rules';
import { useSession } from '@/lib/session';
import { send } from '@/lib/setup';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

let made = 0;
const newKey = () => `new${++made}`;
const tall = { minHeight: 110, textAlignVertical: 'top' } as const;
type View_ = { on: 'form' } | { on: 'lesson' | 'body' | 'hiBody' | 'question'; key: string };

export default function TrainingModule() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSession();
  const read = !!me?.can.includes('cms:read');
  const load = useLoad<{ module: Module }>(read ? `/api/platform/training-modules/${id}` : null);
  if (!read) return <Screen title="Training" back><Note>You do not have access to this.</Note></Screen>;
  const m = load.data?.module;
  if (!m) return <Screen title="Training" back load={load} />;
  return me?.role === 'SUPER_ADMIN' ? <Editor first={m} reload={load.reload} /> : <Facts m={m} />;
}

const States = ({ m }: { m: Module }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
    <Badge text={m.isActive ? 'Published' : 'Draft'} tone={m.isActive ? 'success' : 'neutral'} />
    <Badge text={`Version ${m.version}, since ${day(m.versionPublishedAt)}`} />
  </View>
);

function Facts({ m }: { m: Module }) {
  const router = useRouter();
  return (
    <Screen title={m.title} back footer={<Button icon="eye-outline" title="See it as a learner" onPress={() => router.push({ pathname: '/p/content/training/preview', params: { id: m.id } })} />}>
      <States m={m} />
      <Note tone="info">Only a super admin can change training.</Note>
      <Card>
        {m.summary ? <Txt translate="no">{m.summary}</Txt> : null}
        <Txt>{learnerName(m.audience)}</Txt>
        <Txt>{categoryName(m.category)}</Txt>
        <Txt>{`${m.durationMin} min, ${m.lessons.length} lessons, ${m.questions.length} questions`}</Txt>
        <Txt>{`Pass mark ${m.passMarkPct}%, to finish in ${m.dueDays} days`}</Txt>
      </Card>
    </Screen>
  );
}

function Editor({ first, reload }: { first: Module; reload: () => Promise<unknown> }) {
  const router = useRouter();
  const steps = useSteps();
  const [saved, setSaved] = useState(first);
  const [d, setD] = useState<ModuleDraft>(() => moduleDraft(first));
  const [bump, setBump] = useState(false);
  const [view, setView] = useState<View_>({ on: 'form' });
  const [uploading, setUploading] = useState(false);
  const set = (x: Partial<ModuleDraft>) => setD((old) => ({ ...old, ...x }));
  const dirty = saved.convertedFromLegacy || bump || JSON.stringify(d) !== JSON.stringify(moduleDraft(saved));
  const back: View_ = view.on === 'body' || view.on === 'hiBody' ? { on: 'lesson', key: view.key } : { on: 'form' };
  const leaving = useUnsaved(dirty, view.on === 'form' ? null : () => setView(back));
  const live = saved.isActive;
  const wrong = moduleProblem(d, live);
  const editLesson = (key: string, x: Partial<LessonDraft>) => setD((old) => ({ ...old, lessons: old.lessons.map((l) => (l.key === key ? { ...l, ...x } : l)) }));
  const editQuestion = (key: string, f: (q: QuestionDraft) => QuestionDraft) => setD((old) => ({ ...old, questions: old.questions.map((q) => (q.key === key ? f(q) : q)) }));

  const save = async (active: boolean) => {
    const problem = moduleProblem(d, active);
    if (problem) return steps.toast(problem, 'danger');
    const again = bump ? ' Everybody who has a certificate must do it again.' : '';
    if (active && !live) {
      const gate = d.required ? ' It is required for them.' : '';
      if ((await steps.ask({ title: `Publish ${d.title.trim()}?`, body: `These learners see it at once: ${learnerName(d.audience)}.${gate}${again}`, yes: 'Publish' })) === null) return;
    } else if (!active && live) {
      if ((await steps.ask({ title: 'Take it offline?', body: 'Learners no longer see it. Certificates are kept.', yes: 'Take it offline', danger: true })) === null) return;
    } else if (active && (await steps.ask({ title: 'Save the published module?', body: `Learners see the changes at once.${again}`, yes: bump ? 'Save as a new version' : 'Save and show it', danger: bump })) === null) return;
    await steps.run('save', async () => {
      const { editor } = await send<{ editor: Module }>(`/api/platform/training-modules/${saved.id}`, { method: 'PATCH', json: moduleBody(d, saved, active, bump) });
      setSaved(editor); setD(moduleDraft(editor)); setBump(false);
      steps.toast(editor.isActive ? 'Saved and published' : 'Saved as a draft');
      void reload();
    });
  };
  const remove = () => steps.guard('delete', { title: `Delete ${saved.title}?`, body: 'Its lessons and quiz, and the progress and certificates of everybody, are deleted. This cannot be undone.', yes: 'Delete for good', danger: true }, () => send(`/api/platform/training-modules/${saved.id}`, { method: 'DELETE' }))
    .then((ok) => { if (ok) { steps.toast('Deleted'); leaving(() => router.back()); } });

  if (view.on === 'lesson' || view.on === 'body' || view.on === 'hiBody') {
    const at = d.lessons.findIndex((x) => x.key === view.key);
    const l = d.lessons[at];
    if (l && view.on !== 'lesson') {
      const hi = view.on === 'hiBody';
      return <TextEditor key={view.on} title={hi ? 'Text in Hindi' : 'Text of the lesson'} value={hi ? l.hiBody : l.body} max={20_000} marks={['h2', 'h3', 'bold', 'italic', 'ul', 'ol']} blocks={parseLesson} linkHint="https://…" link={(h) => (/^https?:\/\//i.test(h) ? null : 'The address must start with https://')}
        onChange={(t) => editLesson(l.key, hi ? { hiBody: t } : { body: t })} onClose={() => setView(back)} />;
    }
    if (l) return <LessonForm l={l} at={at} onBusy={setUploading} edit={(x) => editLesson(l.key, x)} write={(on) => setView({ on, key: l.key })} onClose={() => setView({ on: 'form' })} uploading={uploading}
      onDelete={() => { setView({ on: 'form' }); set({ lessons: d.lessons.filter((x) => x.key !== l.key) }); }} />;
  }
  if (view.on === 'question') {
    const at = d.questions.findIndex((x) => x.key === view.key);
    const q = d.questions[at];
    if (q) return <QuestionForm q={q} at={at} edit={(f) => editQuestion(q.key, f)} onClose={() => setView({ on: 'form' })} onDelete={() => { setView({ on: 'form' }); set({ questions: d.questions.filter((x) => x.key !== q.key) }); }} />;
  }
  const addLesson = (kind: Kind) => { const l = newLesson(newKey(), kind); set({ lessons: [...d.lessons, l] }); setView({ on: 'lesson', key: l.key }); };
  const addQuestion = () => { const q = newQuestion(newKey()); set({ questions: [...d.questions, q] }); setView({ on: 'question', key: q.key }); };
  const number = (label: string, k: 'minutes' | 'order' | 'pass' | 'attempts' | 'wait' | 'due', hint?: string) => <Field label={label} hint={hint} value={d[k]} keyboardType="number-pad" maxLength={5} onChangeText={(v) => set({ [k]: typedWhole(v) })} />;
  const busy = steps.busy === 'save' || uploading;
  return (
    <Screen title={saved.title} back footer={(
      <>
        {wrong ? <Txt v="small" color="danger">{wrong}</Txt> : null}
        {live ? <Button icon="checkmark" title="Save" busy={busy} disabled={!!wrong || !dirty} onPress={() => void save(true)} />
          : <View style={{ flexDirection: 'row', gap: space.sm }}><Button kind="outline" title="Save draft" style={{ flex: 1 }} busy={busy} disabled={!!wrong || !dirty} onPress={() => void save(false)} /><Button icon="earth" title="Publish" style={{ flex: 1 }} disabled={!!wrong || busy} onPress={() => void save(true)} /></View>}
      </>
    )}>
      <States m={saved} />
      {saved.convertedFromLegacy && <Note tone="info">This module had one long page. It is split into lessons here. Save it to keep them.</Note>}
      <Button kind="outline" icon="eye-outline" title={dirty ? 'See the saved one as a learner' : 'See it as a learner'} onPress={() => router.push({ pathname: '/p/content/training/preview', params: { id: saved.id } })} />
      <Card>
        <Field label="Title" value={d.title} maxLength={160} onChangeText={(title) => set({ title })} />
        <Field label="Summary" value={d.summary} maxLength={500} multiline onChangeText={(summary) => set({ summary })} />
        <Segments label="Who is it for?" value={d.audience} options={LEARNERS} onChange={(audience) => set({ audience, category: categoriesFor(audience)[0]!, blocksShift: audience === 'RIDER' && d.blocksShift })} />
        <Pick label="Category" value={d.category} options={categoriesFor(d.audience, d.category).map((x) => ({ id: x, label: categoryName(x) }))} onChange={(category) => set({ category })} />
        <MediaField label="Cover photo" folder="training/hero" ratio={16 / 9} value={d.hero} onChange={(hero) => set({ hero })} onBusy={setUploading} />
      </Card>
      <Card>
        <Head>{`Lessons (${d.lessons.length})`}</Head>
        {d.lessons.length > 0 && <DragList items={d.lessons.map((l, i) => ({ id: l.key, title: l.title || `${i + 1}`, sub: lessonProblem(l) ?? KINDS.find((k) => k.id === l.kind)!.label }))} onMove={(a, b) => set({ lessons: moved(d.lessons, a, b) })} onOpen={(key) => setView({ on: 'lesson', key })} />}
        {d.lessons.length < 60 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{KINDS.map((k) => <Button key={k.id} small kind="soft" icon="add" title={k.label} style={{ minHeight: 48 }} onPress={() => addLesson(k.id)} />)}</View>}
      </Card>
      <Card>
        <Head>{`Quiz (${d.questions.length})`}</Head>
        <Txt v="small" color="muted">Without questions, finishing the lessons gives the certificate.</Txt>
        {d.questions.length > 0 && <DragList items={d.questions.map((q, i) => ({ id: q.key, title: q.prompt || `${i + 1}`, sub: questionProblem(q) ?? `${q.options.length} answers` }))} onMove={(a, b) => set({ questions: moved(d.questions, a, b) })} onOpen={(key) => setView({ on: 'question', key })} />}
        {d.questions.length < 50 && <Button kind="soft" icon="add" title="Add a question" onPress={addQuestion} />}
        {number('Pass mark in %', 'pass')}
        {number('Number of tries', 'attempts', 'Leave it empty for no limit.')}
        {number('Wait between tries, in minutes', 'wait')}
      </Card>
      <Card>
        <Head>Rules</Head>
        <Toggle title="Required" sub="These learners must finish it." value={d.required} onChange={(required) => set({ required })} />
        {d.audience === 'RIDER' && <Toggle title="Needed to go online" sub="Counts only while that switch is on in Training." value={d.blocksShift} onChange={(blocksShift) => set({ blocksShift })} />}
        {number('Days to finish', 'due')}
        {number('Takes, in minutes', 'minutes')}
        {number('Place in the list', 'order')}
      </Card>
      <Card>
        <Head>Hindi</Head>
        <Txt v="small" color="muted">Optional. What is empty is shown in English.</Txt>
        <Field label="Title in Hindi" value={d.hiTitle} maxLength={160} onChangeText={(hiTitle) => set({ hiTitle })} />
        <Field label="Summary in Hindi" value={d.hiSummary} maxLength={500} multiline onChangeText={(hiSummary) => set({ hiSummary })} />
      </Card>
      <Card>
        <Toggle title="Everybody must do it again" sub="For a big change. Saving makes a new version, and old certificates no longer count." value={bump} onChange={setBump} />
        {live && <Button kind="outline" icon="eye-off-outline" title="Take it offline" disabled={busy || !!wrong} onPress={() => void save(false)} />}
        <Button kind="plain" icon="trash-outline" title="Delete the module" busy={steps.busy === 'delete'} disabled={!!steps.busy} onPress={() => void remove()} />
      </Card>
    </Screen>
  );
}

function LessonForm({ l, at, edit, write, onBusy, uploading, onDelete, onClose }: { l: LessonDraft; at: number; edit: (x: Partial<LessonDraft>) => void; write: (on: 'body' | 'hiBody') => void; onBusy: (b: boolean) => void; uploading: boolean; onDelete: () => void; onClose: () => void }) {
  const wrong = lessonProblem(l);
  return (
    <Screen title={`Lesson ${at + 1}`} footer={<>{wrong ? <Txt v="small" color="muted">{wrong}</Txt> : null}<Button icon="checkmark" title="Done" busy={uploading} onPress={onClose} /></>}>
      <Card>
        <Segments label="Kind" value={l.kind} options={KINDS} onChange={(kind) => edit({ kind })} />
        <Field label="Title" value={l.title} maxLength={200} onChangeText={(title) => edit({ title })} />
        {l.kind === 'IMAGE' && <MediaField label="Picture" folder="training/lessons" ratio={16 / 9} value={l.media} onChange={(media) => edit({ media })} onBusy={onBusy} />}
        {l.kind === 'VIDEO' && (
          <>
            <MediaField label="Video" kind="video" folder="training/lessons" value={l.media} onChange={(media) => edit({ media })} onBusy={onBusy} />
            <Field label="Or the address of a video" placeholder="https://…" value={l.media} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={2048} onChangeText={(media) => edit({ media })} />
          </>
        )}
        {l.kind === 'CHECKLIST' && <Field label="Checklist" hint="One point on each line." value={l.items} multiline style={tall} onChangeText={(items) => edit({ items })} />}
        <Txt numberOfLines={4} color="muted" translate="no">{l.body.trim() || '—'}</Txt>
        <Button kind="soft" icon="create-outline" title="Write the text" onPress={() => write('body')} />
      </Card>
      <Card>
        <Head>Hindi</Head>
        <Txt v="small" color="muted">Optional. What is empty is shown in English.</Txt>
        <Field label="Title in Hindi" value={l.hiTitle} maxLength={200} onChangeText={(hiTitle) => edit({ hiTitle })} />
        {l.kind === 'CHECKLIST' && <Field label="Checklist in Hindi" hint="As many lines as in English." value={l.hiItems} multiline style={tall} onChangeText={(hiItems) => edit({ hiItems })} />}
        <Button kind="outline" icon="create-outline" title="Write the text in Hindi" onPress={() => write('hiBody')} />
      </Card>
      <Button kind="plain" icon="trash-outline" title="Remove this lesson" onPress={onDelete} />
    </Screen>
  );
}

function QuestionForm({ q, at, edit, onDelete, onClose }: { q: QuestionDraft; at: number; edit: (f: (q: QuestionDraft) => QuestionDraft) => void; onDelete: () => void; onClose: () => void }) {
  const wrong = questionProblem(q);
  const put = (list: string[], i: number, v: string) => list.map((x, n) => (n === i ? v : x));
  return (
    <Screen title={`Question ${at + 1}`} footer={<>{wrong ? <Txt v="small" color="muted">{wrong}</Txt> : null}<Button icon="checkmark" title="Done" onPress={onClose} /></>}>
      <Card>
        <Field label="Question" value={q.prompt} maxLength={500} multiline onChangeText={(prompt) => edit((x) => ({ ...x, prompt }))} />
        {q.options.map((o, i) => (
          <View key={i} style={{ gap: space.xs }}>
            <Field label={`Answer ${i + 1}`} value={o} maxLength={200} onChangeText={(v) => edit((x) => ({ ...x, options: put(x.options, i, v) }))} />
            {q.options.length > 2 && <Button small kind="plain" icon="trash-outline" title="Remove this answer" style={{ minHeight: 48, alignSelf: 'flex-start' }} onPress={() => edit((x) => withoutOption(x, i))} />}
          </View>
        ))}
        {q.options.length < 6 && <Button kind="soft" icon="add" title="Add an answer" onPress={() => edit((x) => ({ ...x, options: [...x.options, ''], hiOptions: [...x.hiOptions, ''] }))} />}
        <Pick label="The right answer" value={String(q.correct)} options={q.options.map((o, i) => ({ id: String(i), label: `${i + 1}. ${o}`, raw: true }))} onChange={(v) => edit((x) => ({ ...x, correct: Number(v) }))} />
        <Field label="Why it is right" hint="Shown after the quiz." value={q.explanation} maxLength={1000} multiline onChangeText={(explanation) => edit((x) => ({ ...x, explanation }))} />
      </Card>
      <Card>
        <Head>Hindi</Head>
        <Txt v="small" color="muted">Optional. What is empty is shown in English.</Txt>
        <Field label="Question in Hindi" value={q.hiPrompt} maxLength={500} multiline onChangeText={(hiPrompt) => edit((x) => ({ ...x, hiPrompt }))} />
        {q.hiOptions.map((o, i) => <Field key={i} label={`Answer ${i + 1} in Hindi`} value={o} maxLength={200} onChangeText={(v) => edit((x) => ({ ...x, hiOptions: put(x.hiOptions, i, v) }))} />)}
        <Field label="Why it is right, in Hindi" value={q.hiExplanation} maxLength={1000} multiline onChangeText={(hiExplanation) => edit((x) => ({ ...x, hiExplanation }))} />
      </Card>
      <Button kind="plain" icon="trash-outline" title="Remove this question" onPress={onDelete} />
    </Screen>
  );
}
