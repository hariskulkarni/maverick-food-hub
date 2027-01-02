/**
 * The last step of an import: what needs a choice, where every row goes, and what changes. Nothing is saved before
 * the button, and then only what is shown here.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Badge, Button, Card, Screen, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { dishCount, refusalReason } from '@/lib/menu-rules';
import { space, useTheme } from '@/lib/theme';
import { ChangeList, type Entry, type Problem } from './change-list';
import { ChoiceSheet, Note, Pick, Tick, type Choice } from './parts';

export type Answers = Record<string, string>;
export interface Saved { created: number; updated: number; switchedOff: number; categoriesCreated: number }
interface Option { kind: 'use' | 'move' | 'id' | 'row' | 'veg' | 'nonveg' | 'new' | 'skip'; value: string; name?: string; category?: string; row?: number }
interface Question { key: string; kind: 'category' | 'dish' | 'id' | 'twice' | 'veg' | 'mark' | 'child'; rows: number[]; name: string; category: string; options: Option[]; answer?: string }
interface Preview {
  branch: { id: string; name: string }; entries: Entry[]; problems: Problem[]; left: Problem[]; unchanged: { category: string; name: string; row?: number; why?: Entry['why'] }[];
  off: number; questions: Question[]; places: { key: string; id: string; toName: string; isNew: boolean; added: number; changed: number; same: number }[];
  into?: string; categoryIgnored?: boolean; photoHosts: string[]; categories: { id: string; name: string }[]; check: string;
}
type Choose = (chosen: Answers) => void;
type Chosen = (q: Question) => string | undefined;
export const APPLY = '/api/admin/menu/import/apply';

const KINDS: [Question['kind'], string][] = [
  ['category', 'Which category?'], ['id', 'The ID and the name are of different dishes'], ['twice', 'In the file more than once, with different details'],
  ['dish', 'Is it a dish you already have?'], ['child', 'Is it a size or an add-on you already have?'], ['mark', 'Marked veg, but the name says meat, fish or egg'], ['veg', 'New dish: veg or non-veg?'],
];
const ALL: [Option['kind'], string][] = [['use', 'Use mine for all'], ['move', 'Move all'], ['id', 'Follow the ID for all'], ['new', 'Make all new'], ['veg', 'All veg'], ['nonveg', 'All non-veg'], ['skip', 'Leave all out']];
const label = (o: Option, kind: Question['kind']) =>
  o.kind === 'use' ? (kind === 'category' ? `Use the category ${o.name}` : `Yes, it is ${o.name}`) : o.kind === 'move' ? `Move it from ${o.category}` : o.kind === 'id' ? `Follow the ID and rename ${o.name}` : o.kind === 'row' ? `Row ${o.row}: ${o.name}`
  : o.kind === 'veg' ? 'Veg' : o.kind === 'nonveg' ? 'Non-veg' : o.kind === 'skip' ? 'Leave out' : kind === 'category' ? 'Make a new category' : 'Add as new';

export function ImportReview({ body, answers, onAnswers, head, onDone, onBusy, getProblems }: {
  body: { mode: string } & Record<string, unknown>; answers: Answers; onAnswers: (a: Answers) => void; /** Above the review. */ head: React.ReactNode;
  onDone: (r: Saved, problems: number) => void; onBusy: (b: boolean) => void; getProblems: (n: number) => React.ReactNode;
}) {
  const { toast } = useFeedback();
  const [preview, setPreview] = useState<Preview | null>(null);
  /** Which question the preview on the screen answers. */
  const [seen, setSeen] = useState('');
  const [failed, setFailed] = useState<{ key: string; text: string } | null>(null);
  const [agreed, setAgreed] = useState('');
  const [again, setAgain] = useState(0);
  const [saving, setSaving] = useState(false);

  // The preview follows every choice; an answer to an older choice is dropped.
  const { file, ...rest } = body;
  const key = JSON.stringify([rest, answers, again]);
  useEffect(() => {
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      api<Preview>(APPLY, { json: { ...body, answers, want: 'preview' }, signal: ctl.signal, timeoutMs: 60_000 })
        .then((p) => { if (!ctl.signal.aborted) { setPreview(p); setSeen(key); setFailed(null); } })
        .catch((e) => { if (!ctl.signal.aborted) setFailed({ key, text: saidBy(e) }); });
    }, seen ? 400 : 0);
    return () => { ctl.abort(); clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for everything but the file, which has its own place.
  }, [file, key]);

  const stale = seen !== key;
  const wrong = failed?.key === key ? failed.text : null;
  const choose: Choose = (c) => onAnswers({ ...answers, ...c });
  // While a new preview is on its way, the choice just made; after that, what the server took.
  const chosen: Chosen = (q) => (stale ? answers[q.key] ?? q.answer : q.answer);
  const open = preview?.questions.filter((q) => !chosen(q)).length ?? 0;
  const total = preview?.entries.length ?? 0;
  const off = preview?.off ?? 0;

  async function save() {
    setSaving(true);
    onBusy(true);
    try {
      const r = await api<Saved>(APPLY, { json: { ...body, answers, check: preview!.check, ...(body.mode === 'replace' ? { confirmOff: off } : {}) }, timeoutMs: 120_000 });
      toast('Import saved');
      onDone(r, preview!.problems.length);
    } catch (e) {
      toast(saidBy(e), 'danger');
      if (e instanceof ApiError && ['preview_changed', 'questions'].includes(refusalReason(e.body) ?? '')) setAgain((n) => n + 1);
    } finally { setSaving(false); onBusy(false); }
  }

  return (
    <Screen key="review" title="Check the changes" back
      footer={
        <>
          {wrong && <><Txt v="small" color="danger" accessibilityLiveRegion="polite">{wrong}</Txt><Button kind="outline" icon="refresh" title="Try again" onPress={() => setAgain((n) => n + 1)} /></>}
          {preview && <Button busy={saving || (stale && !wrong)} disabled={stale || open > 0 || total === 0 || (off > 0 && agreed !== key)} onPress={() => void save()}
            title={open > 0 ? `${open} ${open === 1 ? 'choice' : 'choices'} left before you can save` : total === 0 ? 'Nothing to save' : `Save ${total} ${total === 1 ? 'change' : 'changes'}`} />}
        </>
      }>
      {head}
      {!preview ? (!wrong && <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}><ActivityIndicator /><Txt color="muted">Checking every row…</Txt></View>) : (
        <>
          <Txt color="muted">{`These dishes go to the menu of ${preview.branch.name}. Nothing is saved until you press Save.`}</Txt>
          {preview.categoryIgnored && <Note>{`The Category column in your file is not used. Every dish goes to ${preview.into}.`}</Note>}
          {preview.questions.length > 0 && (
            <Card tone="warning">
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Txt v="heading">Needs your choice</Txt><Badge text={open > 0 ? `${open} left` : 'All chosen'} tone={open > 0 ? 'danger' : 'success'} /></View>
              {KINDS.map(([kind, title]) => {
                const list = preview.questions.filter((q) => q.kind === kind);
                return list.length > 0 && <Questions key={kind} title={title} list={list} categories={preview.categories} chosen={chosen} onChoose={choose} />;
              })}
            </Card>
          )}
          {preview.photoHosts.length > 0 && <Note>{`Photos from ${preview.photoHosts.slice(0, 3).join(', ')} will be saved but will not show on Flavrly. Use Add many photos to upload them instead.`}</Note>}
          {preview.places.length > 0 && <Places preview={preview} onChoose={choose} />}
          <Card><Txt v="heading">What changes</Txt><ChangeList entries={preview.entries} problems={preview.problems} left={preview.left} unchanged={preview.unchanged} /></Card>
          {preview.problems.length > 0 && <Txt v="small" color="muted">Rows with a problem are not saved. You can save the good rows now and fix the others after.</Txt>}
          {getProblems(preview.problems.length)}
          {off > 0 && (
            <Card tone="warning">
              <Tick on={agreed === key} disabled={stale} onPress={() => setAgreed(agreed === key ? '' : key)} title={`Yes, switch off ${dishCount(off)} not listed in the file.`} sub="Customers will not see them. Nothing is deleted." />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

function Questions({ title, list, categories, chosen, onChoose }: { title: string; list: Question[]; categories: Preview['categories']; chosen: Chosen; onChoose: Choose }) {
  const [limit, setLimit] = useState(20);
  const [asking, setAsking] = useState<Question | null>(null);
  // One button for all, where every question has exactly one such option.
  const forAll = list.length < 2 ? [] : ALL.filter(([kind]) => list.every((q) => q.options.filter((o) => o.kind === kind).length === 1));
  const rows = (r: number[]) => (r.length === 1 ? `Row ${r[0]}` : r.length <= 5 ? `In rows ${r.join(', ')}` : `${r.length} rows`);
  const optionsOf = (q: Question): Choice<string>[] => [
    ...q.options.map((o) => ({ id: o.value, label: label(o, q.kind) })),
    ...(q.kind === 'category' ? categories.filter((c) => !q.options.some((o) => o.value === c.id)).map((c) => ({ id: c.id, label: c.name, raw: true })) : []),
  ];
  return (
    <View style={{ gap: space.sm }}>
      <Txt v="strong">{title}</Txt>
      {forAll.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {forAll.map(([kind, text]) => <Button key={kind} small kind="outline" title={text} style={{ minHeight: 48 }} onPress={() => onChoose(Object.fromEntries(list.map((q) => [q.key, q.options.find((o) => o.kind === kind)!.value])))} />)}
        </View>
      )}
      {list.slice(0, limit).map((q) => {
        const now = optionsOf(q).find((o) => o.id === chosen(q));
        return (
          <Card key={q.key}>
            {q.name ? <Txt v="strong" translate="no">{q.name}</Txt> : <Txt v="strong">Rows without a category</Txt>}
            {q.category ? <Txt v="small" color="muted" translate="no">{q.category}</Txt> : null}
            {q.rows.length > 0 && <Txt v="small" color="muted">{rows(q.rows)}</Txt>}
            <Button kind={now ? 'soft' : 'outline'} icon={now ? 'checkmark' : 'chevron-down'} title={now?.label ?? 'Choose'} onPress={() => setAsking(q)} />
          </Card>
        );
      })}
      {list.length > limit && <Button kind="plain" title={`Show more (${list.length - limit} left)`} onPress={() => setLimit(limit + 50)} />}
      <ChoiceSheet open={!!asking} title={asking?.name || title} value={(asking && chosen(asking)) ?? null} options={asking ? optionsOf(asking) : []} onClose={() => setAsking(null)} onChange={(v) => { if (asking) onChoose({ [asking.key]: v }); setAsking(null); }} />
    </View>
  );
}

/** Every category that rows go to, with a count for each kind of row. A new one can still be pointed at one there is. */
function Places({ preview, onChoose }: { preview: Preview; onChoose: Choose }) {
  const { c } = useTheme();
  return (
    <Card>
      <Txt v="heading">Where the dishes go</Txt>
      {preview.places.map((p) => (
        <View key={p.id || p.key} style={{ gap: space.xs, borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.sm }}>
          <Txt v="strong" translate="no">{p.toName}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
            {p.isNew && <Badge text="New category" tone="success" />}
            {p.added > 0 && <Txt v="small" color="muted">{`New: ${p.added}`}</Txt>}
            {p.changed > 0 && <Txt v="small" color="muted">{`Changed: ${p.changed}`}</Txt>}
            {p.same > 0 && <Txt v="small" color="muted">{`Unchanged: ${p.same}`}</Txt>}
          </View>
          {p.isNew && !preview.into && preview.categories.length > 0 && <Pick label="Use a category I have instead" value={null} options={preview.categories.map((x) => ({ id: x.id, label: x.name, raw: true }))} onChange={(v) => onChoose({ [p.key]: v })} />}
        </View>
      ))}
    </Card>
  );
}
