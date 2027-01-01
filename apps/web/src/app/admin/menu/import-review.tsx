'use client';
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { reportApiError } from '@/lib/api-error';
import type { ApplyResult, ImportPreview, Option, Question } from '@/server/menu-io';
import { send } from './bulk-dialogs';
import { ChangeList } from './change-list';

type Answers = Record<string, string>;
type Preview = ImportPreview & { branch: { id: string; name: string } };
type Choose = (chosen: Answers) => void;
const PAGE = 30;
const picked = (on: boolean) => `min-h-11 max-w-full rounded-lg border px-3 py-2 text-left text-sm ${on ? 'border-primary bg-primary/10 font-medium text-primary' : 'hover:bg-accent'}`;

/**
 * The last screen of every menu import: what needs a choice, where every row goes, and what changes.
 * Nothing is saved before the button, and then only what is shown here. `body` is sent to `url` as it is.
 */
export function ImportReview<R extends object = ApplyResult>({ url, body, onDone, actions, saveSame }: {
  url: string; body: Record<string, unknown>; onDone: (result: R, seen: { problems: number; answers: Answers }) => void;
  /** More buttons beside Save. */
  actions?: (preview: ImportPreview, answers: Answers) => React.ReactNode;
  /** The button when no dish changes, for an import that saves more than dishes. */
  saveSame?: string;
}) {
  const [answers, setAnswers] = useState<Answers>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [stale, setStale] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [again, setAgain] = useState(0);

  // The preview follows every choice; an answer to an older choice is dropped.
  const { file, ...rest } = body;
  const key = JSON.stringify([rest, answers]);
  useEffect(() => {
    let old = false;
    setStale(true);
    setFailed(false);
    setAgreed(false);
    const timer = setTimeout(async () => {
      const r = await send(url, { ...body, answers, want: 'preview' });
      if (old) return;
      if (r?.ok) { setPreview(await r.json()); setStale(false); return; }
      setFailed(true);
      if (r) await reportApiError(r, 'Could not check it');
    }, preview ? 400 : 0);
    return () => { old = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, file, key, again]);

  const retry = failed && <Button type="button" variant="outline" onClick={() => setAgain((n) => n + 1)}>Try again</Button>;
  if (!preview) return retry || <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Checking every row…</p>;

  const choose: Choose = (chosen) => setAnswers((a) => ({ ...a, ...chosen }));
  // While a new preview is on its way, the choice just made; after that, what the server took.
  const chosen = (q: Question) => (stale ? answers[q.key] ?? q.answer : q.answer);

  async function save() {
    setSaving(true);
    try {
      const r = await send(url, { ...body, answers, check: preview!.check, ...(body.mode === 'replace' ? { confirmOff: preview!.off } : {}) });
      if (!r) return;
      if (!r.ok) {
        const { reason } = await reportApiError(r, 'Nothing was saved');
        if (reason === 'preview_changed' || reason === 'questions') setAgain((n) => n + 1);
        return;
      }
      const result: R = await r.json();
      toast.success('Import saved');
      onDone(result, { problems: preview!.problems.length, answers });
    } finally { setSaving(false); }
  }

  return (
    <ReviewBody preview={preview} chosen={chosen} onChoose={choose} busy={saving || stale} waiting={(saving || stale) && !failed} agreed={agreed} onAgree={setAgreed} onSave={save} saveSame={saveSame}>
      {retry}
      {actions?.(preview, answers)}
    </ReviewBody>
  );
}

/** The review itself, without the sending. */
export function ReviewBody({ preview, chosen, onChoose, busy, waiting, agreed, onAgree, onSave, saveSame, children }: {
  preview: Preview; chosen: Chosen; onChoose: Choose; busy: boolean; waiting: boolean; agreed: boolean; onAgree: (yes: boolean) => void; onSave: () => void; saveSame?: string; children?: React.ReactNode;
}) {
  const open = preview.questions.filter((q) => !chosen(q)).length;
  const total = preview.entries.length;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">These dishes go to the menu of <b className="text-foreground" translate="no">{preview.branch.name}</b>. Nothing is saved until you press Save.</p>
      {preview.categoryIgnored && <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">The Category column in your file is not used. Every dish goes to {preview.into}.</p>}
      {preview.questions.length > 0 && <Questions questions={preview.questions} categories={preview.categories} chosen={chosen} open={open} onChoose={onChoose} />}
      {preview.photoHosts.length > 0 && (
        <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">Photos from {preview.photoHosts.slice(0, 3).join(', ')} will be saved but will not show on Flavrly. Use Add many photos to upload them instead.</p>
      )}
      {preview.places.length > 0 && <Places preview={preview} onChoose={onChoose} />}
      <section aria-label="What changes" aria-busy={busy} className="space-y-2">
        <h3 className="text-sm font-semibold">What changes</h3>
        <ChangeList entries={preview.entries} problems={preview.problems} left={preview.left} unchanged={preview.unchanged} />
      </section>
      {preview.problems.length > 0 && <p className="text-sm text-muted-foreground">Rows with a problem are not saved. You can save the good rows now and fix the others after.</p>}
      {preview.off > 0 && (
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={agreed} onChange={(e) => onAgree(e.target.checked)} />
          <span>Yes, switch off <b>{preview.off === 1 ? '1 dish' : `${preview.off} dishes`}</b> not listed in the file. Customers will not see {preview.off === 1 ? 'it' : 'them'}. Nothing is deleted.</span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="h-auto min-h-11 flex-1 whitespace-normal" onClick={onSave} disabled={busy || open > 0 || (total === 0 && !saveSame) || (preview.off > 0 && !agreed)}>
          {waiting ? 'Please wait…' : open > 0 ? `${open} ${open === 1 ? 'choice' : 'choices'} left before you can save` : total === 0 ? saveSame ?? 'Nothing to save' : `Save ${total} ${total === 1 ? 'change' : 'changes'}`}
        </Button>
        {children}
      </div>
    </div>
  );
}

const KINDS: [Question['kind'], string][] = [
  ['category', 'Which category?'], ['id', 'The ID and the name are of different dishes'], ['twice', 'In the file more than once, with different details'],
  ['dish', 'Is it a dish you already have?'], ['child', 'Is it a size or an add-on you already have?'], ['mark', 'Marked veg, but the name says meat, fish or egg'], ['veg', 'New dish: veg or non-veg?'],
];

type Chosen = (q: Question) => string | undefined;

function Questions({ questions, categories, chosen, open, onChoose }: { questions: Question[]; categories: { id: string; name: string }[]; chosen: Chosen; open: number; onChoose: Choose }) {
  return (
    <section aria-label="Needs your choice" className="space-y-4 rounded-xl border border-warning/50 bg-warning/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Needs your choice</h3>
        <Badge variant={open > 0 ? 'warning' : 'success'}>{open > 0 ? `${open} left` : 'All chosen'}</Badge>
      </div>
      {KINDS.map(([kind, title]) => {
        const list = questions.filter((q) => q.kind === kind);
        return list.length > 0 && <Group key={kind} title={title} list={list} categories={categories} chosen={chosen} onChoose={onChoose} />;
      })}
    </section>
  );
}

const ALL: [Option['kind'], string][] = [['use', 'Use mine for all'], ['move', 'Move all'], ['id', 'Follow the ID for all'], ['new', 'Make all new'], ['veg', 'All veg'], ['nonveg', 'All non-veg'], ['skip', 'Leave all out']];

function Group({ title, list, categories, chosen, onChoose }: { title: string; list: Question[]; categories: { id: string; name: string }[]; chosen: Chosen; onChoose: Choose }) {
  const [limit, setLimit] = useState(PAGE);
  // One button for all, where every question has exactly one such option.
  const forAll = list.length < 2 ? [] : ALL.filter(([kind]) => list.every((q) => q.options.filter((o) => o.kind === kind).length === 1));
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-medium">{title}</h4>
      {forAll.length > 0 && (
        <div role="group" aria-label={title} className="flex flex-wrap gap-2">
          {forAll.map(([kind, label]) => (
            <Button key={kind} type="button" size="sm" variant="outline" onClick={() => onChoose(Object.fromEntries(list.map((q) => [q.key, q.options.find((o) => o.kind === kind)!.value])))}>{label}</Button>
          ))}
        </div>
      )}
      <ul className="space-y-2">
        {list.slice(0, limit).map((q) => <Ask key={q.key} q={q} value={chosen(q)} categories={categories} onChoose={(v) => onChoose({ [q.key]: v })} />)}
      </ul>
      {list.length > limit && <Button type="button" size="sm" variant="ghost" onClick={() => setLimit(limit + 100)}>Show more ({list.length - limit} left)</Button>}
    </div>
  );
}

const rowText = (rows: number[]) => (rows.length === 0 ? null : rows.length === 1 ? `Row ${rows[0]}` : rows.length <= 5 ? `In rows ${rows.join(', ')}` : `${rows.length} rows`);

function Ask({ q, value, categories, onChoose }: { q: Question; value?: string; categories: { id: string; name: string }[]; onChoose: (value: string) => void }) {
  const others = categories.filter((c) => !q.options.some((o) => o.value === c.id));
  const name = q.name || (q.kind === 'category' ? null : '');
  return (
    <li className="space-y-2 rounded-lg border bg-background p-3">
      <p className="break-words text-sm">
        {name === null ? <span className="font-medium">Rows without a category</span> : <span className="font-medium" translate="no">{name}</span>}
        {q.category && <span className="text-xs text-muted-foreground" translate="no"> · {q.category}</span>}
        {q.rows.length > 0 && <span className="block text-xs text-muted-foreground">{rowText(q.rows)}</span>}
      </p>
      <div role="group" aria-label={q.name || 'Rows without a category'} className="flex flex-wrap gap-2">
        {q.options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} className={picked(value === o.value)} onClick={() => onChoose(o.value)}><Label o={o} kind={q.kind} /></button>)}
        {q.kind === 'category' && others.length > 0 && (
          // A native list: phones scroll it better.
          <select aria-label="Another category" value={others.some((c) => c.id === value) ? value : ''} onChange={(e) => e.target.value && onChoose(e.target.value)}
            className={`h-11 min-w-0 max-w-full rounded-lg border bg-background px-2 text-sm ${others.some((c) => c.id === value) ? 'border-primary text-primary' : 'border-input'}`}>
            <option value="">Another category</option>
            {others.map((c) => <option key={c.id} value={c.id} translate="no">{c.name}</option>)}
          </select>
        )}
      </div>
    </li>
  );
}

function Label({ o, kind }: { o: Option; kind: Question['kind'] }) {
  const name = <span translate="no" className="break-words font-medium">{o.name}</span>;
  if (o.kind === 'use') return kind === 'category' ? <>Use {name}</> : <>Update {name}</>;
  if (o.kind === 'move') return <>Move it from <span translate="no" className="font-medium">{o.category}</span></>;
  if (o.kind === 'id') return <>Rename {name}</>;
  if (o.kind === 'row') return <>Row {o.row}: {name}</>;
  if (o.kind === 'veg') return <>Veg</>;
  if (o.kind === 'nonveg') return <>Non-veg</>;
  if (o.kind === 'skip') return <>Leave out</>;
  return kind === 'category' ? <>Make a new category</> : <>Add as new</>;
}

/** Every category that rows go to, with a count for each kind of row. A new one can still be pointed at one there is. */
function Places({ preview, onChoose }: { preview: Preview; onChoose: Choose }) {
  return (
    <section aria-label="Where the dishes go" className="space-y-2">
      <h3 className="text-sm font-semibold">Where the dishes go</h3>
      <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border text-sm">
        {preview.places.map((p) => (
          <li key={p.id || p.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
            <span className="min-w-0 break-words"><span className="font-medium" translate="no">{p.toName}</span>{p.isNew && <Badge variant="success" className="ml-2 text-[10px]">New category</Badge>}</span>
            <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {p.added > 0 && <span>New: {p.added}</span>}{p.changed > 0 && <span>Changed: {p.changed}</span>}{p.same > 0 && <span>Unchanged: {p.same}</span>}
            </span>
            {p.isNew && !preview.into && preview.categories.length > 0 && (
              <select aria-label="Use another category instead" value="" onChange={(e) => e.target.value && onChoose({ [p.key]: e.target.value })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs">
                <option value="">Use a category I have instead</option>
                {preview.categories.map((c) => <option key={c.id} value={c.id} translate="no">{c.name}</option>)}
              </select>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
