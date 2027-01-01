'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { reportApiError } from '@/lib/api-error';
import type { ApplyResult, FileColumns, ImportMode, ImportPreview, MenuFile } from '@/server/menu-io';
import { many, Pick, send } from './bulk-dialogs';
import { ChangeList, Checks } from './change-list';

type Category = { id: string; name: string };
type Field = { field: string; header: string };
interface Parsed { file: MenuFile; columns?: FileColumns; fields: Field[] }
const FROM_FILE = 'file';
const NEW = 'new';
const SKIP = 'skip';
const APPLY = '/api/admin/menu/import/apply';

/** Upload or paste dishes, look at every change, then save. Nothing is saved before the last button. */
export function ImportFlow({ branchId, categories, initialCategoryId, onSaved }: { branchId?: string; categories: Category[]; initialCategoryId?: string; onSaved: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState(initialCategoryId ?? FROM_FILE);
  const [newName, setNewName] = useState('');
  const [source, setSource] = useState<'file' | 'paste'>('file');
  const [upload, setUpload] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [matching, setMatching] = useState<{ columns: FileColumns; fields: Field[] } | null>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mode, setMode] = useState<ImportMode>('both');
  const [replaced, setReplaced] = useState<string[]>([]);
  const [move, setMove] = useState<number[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<ApplyResult | null>(null);

  const oneCategory = where !== FROM_FILE;
  const into = where === FROM_FILE ? undefined : where === NEW ? { newCategory: newName.trim() } : { categoryId: where };
  const intoName = where === NEW ? newName.trim() : categories.find((c) => c.id === where)?.name;
  const request = { branchId, file: parsed?.file, mode, categoryIds: replaced, into, move };

  async function read(columns?: ColumnMatch) {
    const form = new FormData();
    if (source === 'file') form.append('file', upload!); else form.append('text', text);
    if (branchId) form.append('branchId', branchId);
    if (oneCategory) form.append('chosenCategory', '1');
    if (columns) form.append('columns', JSON.stringify(columns));
    setBusy(true);
    try {
      const r = await fetch('/api/admin/menu/import', { method: 'POST', body: form }).catch(() => null);
      if (!r) { toast.error('Could not read it', { description: 'Network problem. Check your connection and try again.' }); return; }
      if (!r.ok) {
        const body = await r.clone().json().catch(() => null);
        if (body?.reason === 'columns') { setMatching({ columns: body.columns, fields: body.fields }); return; }
        await reportApiError(r, 'Could not read it');
        return;
      }
      setMatching(null);
      setMove([]);
      setPreview(null);
      setParsed(await r.json());
    } finally { setBusy(false); }
  }

  // The preview follows every choice on its screen; an answer to an older choice is dropped.
  const key = parsed && JSON.stringify([mode, replaced, move]);
  useEffect(() => {
    if (!parsed || done) return;
    let stale = false;
    setAgreed(false);
    setBusy(true);
    (async () => {
      const r = await send(APPLY, { ...request, want: 'preview' });
      if (stale) return;
      setBusy(false);
      if (!r) return;
      if (!r.ok) { await reportApiError(r, 'Could not check it'); return; }
      setPreview(await r.json());
    })();
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, key]);

  async function save() {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await send(APPLY, { ...request, ...(mode === 'replace' ? { confirmOff: preview.off } : {}) });
      if (!r) return;
      if (!r.ok) { await reportApiError(r, 'Nothing was saved'); return; }
      const result: ApplyResult = await r.json();
      setDone(result);
      toast.success('Import saved');
      onSaved();
    } finally { setBusy(false); }
  }

  async function downloadProblems() {
    const r = await send(APPLY, { ...request, want: 'problems' });
    if (!r) return;
    if (!r.ok) { await reportApiError(r, 'Could not make the file'); return; }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flavrly-rows-to-fix.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  }

  const restart = () => { setDone(null); setParsed(null); setPreview(null); setMatching(null); setUpload(null); setText(''); setMode('both'); setReplaced([]); if (fileRef.current) fileRef.current.value = ''; };
  const fixButton = preview && preview.problems.length > 0 && (
    <Button type="button" variant="outline" onClick={downloadProblems}><Download className="size-4" /> Download the {preview.problems.length} {preview.problems.length === 1 ? 'row' : 'rows'} to fix</Button>
  );

  if (done) {
    return (
      <div className="space-y-4">
        <p role="status" className="text-sm">
          Saved: {done.created} new, {done.updated} changed{done.switchedOff > 0 && `, ${done.switchedOff} switched off`}{done.categoriesCreated > 0 && `, ${done.categoriesCreated} new ${done.categoriesCreated === 1 ? 'category' : 'categories'}`}.
          {' '}You can undo this in History.
        </p>
        {fixButton && <p className="text-sm text-muted-foreground">Some rows had a problem and were not saved. Download them, fix what the Reason column says, and upload that file. Dishes already saved are not added again.</p>}
        <div className="flex flex-wrap gap-2">{fixButton}<Button type="button" variant="outline" onClick={restart}>Import another file</Button></div>
      </div>
    );
  }

  if (matching) return <MatchColumns {...matching} needCategory={!oneCategory} busy={busy} onBack={() => setMatching(null)} onDone={read} />;

  if (parsed) {
    const options: [ImportMode, string][] = [
      ['both', 'Add new dishes and update the others'], ['add', 'Only add new dishes'], ['update', 'Only update dishes I have'],
      ...(categories.length > 0 && where !== NEW ? [['replace', 'Replace: also switch off dishes that are not in the file'] as [ImportMode, string]] : []),
    ];
    const total = preview?.entries.length ?? 0;
    const pickCategories = mode === 'replace' && !oneCategory;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => { setParsed(null); setPreview(null); }}><ArrowLeft className="size-4" /> Back</Button>
          {parsed.columns && <Button type="button" size="sm" variant="ghost" onClick={() => { setMatching({ columns: parsed.columns!, fields: parsed.fields }); setParsed(null); }}>Check the columns</Button>}
        </div>
        <Pick id="import-mode" label="What should this import do?" value={mode} onChange={(v) => setMode(v as ImportMode)} options={options} />
        {pickCategories && (
          <>
            <Checks label="Categories to replace" options={categories} value={replaced} onChange={setReplaced} />
            <p className="text-sm text-muted-foreground">Only the categories you tick are touched. Rows for other categories are left out, and their dishes stay as they are.</p>
          </>
        )}
        {preview?.categoryIgnored && <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">The Category column in your file is not used. Every dish goes to {preview.into}.</p>}
        {preview && preview.elsewhere.length > 0 && <Elsewhere items={preview.elsewhere} into={preview.into!} onChange={setMove} />}
        {preview && preview.photoHosts.length > 0 && (
          <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">Photos from {preview.photoHosts.slice(0, 3).join(', ')} will be saved but will not show on Flavrly. Use Add many photos to upload them instead.</p>
        )}
        <div aria-busy={busy}>{preview ? <ChangeList entries={preview.entries} problems={preview.problems} left={preview.left} unchanged={preview.unchanged} /> : <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Checking every row…</p>}</div>
        {preview && preview.problems.length > 0 && <p className="text-sm text-muted-foreground">Rows with a problem are not saved. You can save the good rows now and fix the others after.</p>}
        {preview && preview.off > 0 && (
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>Yes, switch off <b>{preview.off === 1 ? '1 dish' : `${preview.off} dishes`}</b> not listed in the file. Customers will not see {preview.off === 1 ? 'it' : 'them'}. Nothing is deleted.</span>
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="flex-1" onClick={save} disabled={busy || total === 0 || (preview!.off > 0 && !agreed)}>
            {busy ? 'Please wait…' : total === 0 ? 'Nothing to save' : `Save ${total} ${total === 1 ? 'change' : 'changes'}`}
          </Button>
          {fixButton}
        </div>
      </div>
    );
  }

  const ready = (source === 'file' ? !!upload : text.trim() !== '') && (where !== NEW || newName.trim() !== '');
  const template = categories.some((c) => c.id === where) && `/api/admin/menu/export?categories=${where}${branchId ? `&branchId=${branchId}` : ''}`;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) read(); }}>
      <Pick id="import-where" label="Where should these dishes go?" value={where} onChange={(v) => { setWhere(v); setMode('both'); setReplaced([]); }}
        options={[[FROM_FILE, 'Use the categories in the file'], ...categories.map((c): [string, string] => [c.id, c.name]), [NEW, '+ New category']]} />
      {where === NEW && (
        <div>
          <Label htmlFor="import-new-category">New category name</Label>
          <Input id="import-new-category" className="mt-1" maxLength={120} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Starters" />
          <p className="mt-1 text-xs text-muted-foreground">It is made when you save the import, not before.</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2 text-sm">
        {template ? (
          <>
            <Button asChild size="sm" variant="outline"><a href={template} download><Download className="size-4" /> Download template with its dishes</a></Button>
            <Button asChild size="sm" variant="outline"><a href={`${template}&blank=1`} download><Download className="size-4" /> Empty template</a></Button>
          </>
        ) : (
          <>
            <Button asChild size="sm" variant="outline"><a href="/api/admin/menu/template" download><Download className="size-4" /> Empty template</a></Button>
            <Button asChild size="sm" variant="outline"><a href="/api/admin/menu/template?prefill=indian" download><Download className="size-4" /> Template with common Indian dishes</a></Button>
          </>
        )}
      </div>
      <div role="group" aria-label="How to bring in the dishes" className="grid grid-cols-2 gap-2">
        {([['file', 'Upload a file'], ['paste', 'Paste rows']] as const).map(([v, l]) => (
          <button key={v} type="button" aria-pressed={source === v} onClick={() => setSource(v)} className={`min-h-11 rounded-lg border px-3 text-sm font-medium ${source === v ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent'}`}>{l}</button>
        ))}
      </div>
      {source === 'file' ? (
        <div>
          <Label htmlFor="import-file">Excel (.xlsx) or .csv file, up to 10 MB</Label>
          <input ref={fileRef} id="import-file" type="file" accept=".csv,.xlsx" onChange={(e) => setUpload(e.target.files?.[0] ?? null)}
            className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:text-sm file:font-medium" />
          {upload && <p className="mt-1 break-words text-xs text-muted-foreground">Chosen: {upload.name}</p>}
        </div>
      ) : (
        <div>
          <Label htmlFor="import-text">Copy rows in Excel or Google Sheets and paste them here</Label>
          <textarea id="import-text" rows={6} value={text} onChange={(e) => setText(e.target.value)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
          <p className="mt-1 text-xs text-muted-foreground">{oneCategory ? 'Without column names, use this order: name, price, veg or non-veg, description.' : 'Copy the row with the column names too.'}</p>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        An empty cell changes nothing. A new dish needs a name, a price, and Veg or Non-Veg.{oneCategory && intoName && ` Every dish goes to ${intoName}.`} You see every change before anything is saved.
      </p>
      <Button type="submit" className="w-full" disabled={!ready || busy}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} {busy ? 'Reading…' : 'Check the dishes'}</Button>
    </form>
  );
}

type ColumnMatch = { headerRow: number; map: Record<string, number> };

/** Dishes whose name is already in another category: add a second one here, or move the one there is. */
function Elsewhere({ items, into, onChange }: { items: ImportPreview['elsewhere']; into: string; onChange: (move: number[]) => void }) {
  const moving = items.filter((i) => i.move).map((i) => i.index);
  return (
    <section aria-label="Dishes in another category" className="space-y-2 rounded-lg border p-3">
      <p className="text-sm font-medium">{many(items.length)} {items.length === 1 ? 'is' : 'are'} already in another category</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => onChange([])}>Add all here as well</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => onChange(items.map((i) => i.index))}>Move all here</Button>
      </div>
      <ul className="max-h-60 divide-y overflow-y-auto">
        {items.map((i) => (
          <li key={i.index} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 break-words">{i.name} <span className="text-xs text-muted-foreground">now in {i.category}</span></span>
            <span role="group" aria-label={`${i.name}: add to ${into} or move`} className="flex gap-1">
              {([[false, 'Add here as well'], [true, 'Move it here']] as const).map(([m, l]) => (
                <button key={l} type="button" aria-pressed={i.move === m} onClick={() => onChange(m ? [...moving, i.index] : moving.filter((x) => x !== i.index))}
                  className={`min-h-9 rounded-md border px-2.5 text-xs font-medium ${i.move === m ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent'}`}>{l}</button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MatchColumns({ columns, fields, needCategory, busy, onBack, onDone }: {
  columns: FileColumns; fields: Field[]; needCategory: boolean; busy: boolean; onBack: () => void; onDone: (c: ColumnMatch) => void;
}) {
  const [map, setMap] = useState<Record<string, number>>(columns.map);
  const [noHeader, setNoHeader] = useState(columns.headerRow === 0);
  const needed = needCategory ? ['category', 'name'] : ['name'];
  const missing = fields.filter((f) => needed.includes(f.field) && !map[f.field]);
  const options: [string, string][] = [[SKIP, 'Not in my file'], ...columns.headers.map((h): [string, string] => [String(h.index), h.text])];
  return (
    <div className="space-y-4">
      <Button type="button" size="sm" variant="ghost" onClick={onBack}><ArrowLeft className="size-4" /> Back</Button>
      <p className="text-sm">Tell us which column of your file is which. Columns you leave out change nothing.</p>
      <label className="flex cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-primary" checked={noHeader} onChange={(e) => setNoHeader(e.target.checked)} />
        The first row is already a dish, not column names
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.filter((f) => needCategory || f.field !== 'category').map((f) => (
          <Pick key={f.field} id={`match-${f.field}`} label={needed.includes(f.field) ? `${f.header} (needed)` : f.header} value={String(map[f.field] ?? SKIP)}
            onChange={(v) => setMap(({ [f.field]: _, ...rest }) => (v === SKIP ? rest : { ...rest, [f.field]: Number(v) }))} options={options} />
        ))}
      </div>
      {missing.length > 0 && <p role="alert" className="text-sm text-muted-foreground">Still needed: {missing.map((f) => f.header).join(', ')}.</p>}
      <Button type="button" className="w-full" disabled={busy || missing.length > 0} onClick={() => onDone({ headerRow: noHeader ? 0 : columns.headerRow || 1, map })}>{busy ? 'Reading…' : 'Continue'}</Button>
    </div>
  );
}
