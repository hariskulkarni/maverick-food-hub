import { useState } from 'react';
import { View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useLocalSearchParams } from 'expo-router';
import { Button, Card, Empty, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { useFiles } from '@/components/menu/files';
import { APPLY, ImportReview, type Answers, type Saved } from '@/components/menu/import-review';
import { Note, Pick, Segments, Tick, Ticks, useUnsaved } from '@/components/menu/parts';
import { api, ApiError } from '@/lib/api';
import { filePart, saidBy, useMenu } from '@/lib/menu';
import { plural, refusalReason } from '@/lib/menu-rules';
import { space } from '@/lib/theme';

interface FieldName { field: string; header: string }
interface Columns { headerRow: number; headers: { index: number; text: string }[]; map: Record<string, number>; notRead?: { columns: string[]; sheets: string[] } }
interface Parsed { file: unknown; columns?: Columns; fields: FieldName[] }
type Mode = 'both' | 'add' | 'update' | 'replace';
const FROM_FILE = 'file';
const NEW = 'new';
const SKIP = 'skip';
const CSV = ['text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

/** Upload or paste dishes, look at every change, then save. Nothing is saved before the last button. */
export default function Import() {
  const params = useLocalSearchParams<{ category?: string }>();
  const { ask, toast } = useFeedback();
  const { load, menu } = useMenu();
  const files = useFiles();
  const [where, setWhere] = useState(params.category ?? FROM_FILE);
  const [newName, setNewName] = useState('');
  const [source, setSource] = useState<'file' | 'paste'>('file');
  const [upload, setUpload] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [text, setText] = useState('');
  const [matching, setMatching] = useState<{ columns: Columns; fields: FieldName[] } | null>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [mode, setMode] = useState<Mode>('both');
  const [replaced, setReplaced] = useState<string[]>([]);
  const [done, setDone] = useState<{ result: Saved; problems: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const categories = menu?.categories ?? [];
  const branchId = menu?.branchId;
  const oneCategory = where !== FROM_FILE;
  const into = where === FROM_FILE ? undefined : where === NEW ? { newCategory: newName.trim() } : { categoryId: where };
  const intoName = where === NEW ? newName.trim() : categories.find((c) => c.id === where)?.name;
  const request = { branchId, file: parsed?.file, mode, categoryIds: replaced, into };

  async function back() {
    if (busy) return;
    if (matching) { setMatching(null); return; }
    if (Object.keys(answers).length > 0 && (await ask({ title: 'Go back?', body: 'The choices you made here are not kept.', yes: 'Go back', no: 'Stay here', danger: true })) === null) return;
    setParsed(null);
  }
  useUnsaved(false, !done && (matching || parsed) ? () => void back() : null);

  async function read(columns?: { headerRow: number; map: Record<string, number> }) {
    const form = new FormData();
    if (source === 'file') form.append('file', filePart(upload!.uri, upload!.name, upload!.type)); else form.append('text', text);
    if (branchId) form.append('branchId', branchId);
    if (oneCategory) form.append('chosenCategory', '1');
    if (columns) form.append('columns', JSON.stringify(columns));
    setBusy(true);
    try {
      const r = await api<Parsed>('/api/admin/menu/import', { form, timeoutMs: 120_000 });
      setMatching(null);
      setAnswers({});
      setParsed(r);
    } catch (e) {
      if (e instanceof ApiError && refusalReason(e.body) === 'columns') setMatching(e.body as { columns: Columns; fields: FieldName[] });
      else toast(saidBy(e), 'danger');
    } finally { setBusy(false); }
  }
  async function choose() {
    const r = await DocumentPicker.getDocumentAsync({ type: CSV });
    const a = r.canceled ? undefined : r.assets[0];
    if (!a) return;
    // The server knows a file by its ending; some apps hand over a sheet without one.
    if (!/\.(csv|xlsx)$/i.test(a.name)) { toast('Choose an Excel (.xlsx) or .csv file.', 'danger'); return; }
    if ((a.size ?? 0) > 10 * 1024 * 1024) { toast('The file is larger than 10 MB. Remove sheets you do not need, or split it.', 'danger'); return; }
    setUpload({ uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream' });
  }
  const restart = () => { setDone(null); setParsed(null); setMatching(null); setUpload(null); setText(''); setMode('both'); setReplaced([]); setAnswers({}); };
  const fix = 'flavrly-rows-to-fix.xlsx';
  const fixButton = (n: number) => n > 0 && <Button kind="outline" icon="download-outline" title={n === 1 ? 'Download the row to fix' : `Download the ${n} rows to fix`} busy={files.busy === fix} onPress={() => void files.get(APPLY, fix, { ...request, answers, want: 'problems' })} />;

  if (done) {
    const { result: r, problems } = done;
    return (
      <Screen key="done" title="Upload a menu" back footer={<Button kind="outline" title="Import another file" onPress={restart} />}>
        <Empty icon="checkmark-done-outline" title="Import saved" body="You can undo this in History." />
        <Card>
          <Txt>{`New: ${r.created}`}</Txt>
          <Txt>{`Changed: ${r.updated}`}</Txt>
          {r.switchedOff > 0 && <Txt>{`Switched off: ${r.switchedOff}`}</Txt>}
          {r.categoriesCreated > 0 && <Txt>{plural(r.categoriesCreated, 'new category', 'new categories')}</Txt>}
        </Card>
        {problems > 0 && <Txt color="muted">Some rows had a problem and were not saved. Download them, fix what the Reason column says, and upload that file. Dishes already saved are not added again.</Txt>}
        {fixButton(problems)}
        {files.sheet}
      </Screen>
    );
  }
  if (matching) return <MatchColumns key="match" {...matching} needCategory={!oneCategory} busy={busy} onDone={(c) => void read(c)} />;
  if (parsed) {
    const notRead = parsed.columns?.notRead;
    return (
      <ImportReview body={request} answers={answers} onAnswers={setAnswers} getProblems={fixButton} onBusy={setBusy} onDone={(result, problems) => { setDone({ result, problems }); void load.reload(); }}
        head={
          <>
            <Pick label="What should this import do?" value={mode} onChange={setMode} options={[
              { id: 'both', label: 'Add new dishes and update the others' }, { id: 'add', label: 'Only add new dishes' }, { id: 'update', label: 'Only update dishes I have' },
              ...(categories.length > 0 && where !== NEW ? [{ id: 'replace' as const, label: 'Replace: also switch off dishes that are not in the file' }] : []),
            ]} />
            {mode === 'replace' && !oneCategory && (
              <Card>
                <Ticks label="Categories to replace" options={categories} value={replaced} onChange={setReplaced} />
                <Txt v="small" color="muted">Only the categories you tick are touched. Rows for other categories are left out, and their dishes stay as they are.</Txt>
              </Card>
            )}
            {!!notRead?.columns.length && <Txt v="small" color="muted">{`These columns are not used: ${notRead.columns.join(', ')}.`}</Txt>}
            {!!notRead?.sheets.length && <Note>{`Only the first sheet was read. Upload these sheets as files of their own: ${notRead.sheets.join(', ')}.`}</Note>}
            {parsed.columns && <Button kind="plain" title="Check the columns" onPress={() => { setMatching({ columns: parsed.columns!, fields: parsed.fields }); setParsed(null); }} />}
            {files.sheet}
          </>
        } />
    );
  }

  const ready = (source === 'file' ? !!upload : !!text.trim()) && (where !== NEW || !!newName.trim());
  const own = categories.some((c) => c.id === where);
  const template = (blank: boolean) => (own ? `/api/admin/menu/export?branchId=${branchId}&categories=${where}${blank ? '&blank=1' : ''}` : `/api/admin/menu/template${blank ? '' : '?prefill=indian'}`);
  const full = own ? 'category.xlsx' : 'menu-template-indian.xlsx';
  const empty = 'menu-template.xlsx';
  return (
    <Screen key="form" title="Upload a menu" back load={load} footer={menu?.novaryq ? undefined : <Button title="Check the dishes" busy={busy} disabled={!ready || !branchId} onPress={() => void read()} />}>
      {menu?.novaryq ? <Empty icon="sync-outline" title="Your menu is managed in Novaryq" body="Upload new dishes there. They sync here automatically." /> : (
        <>
          <Pick label="Where should these dishes go?" value={where} onChange={(v) => { setWhere(v); setMode('both'); setReplaced([]); }}
            options={[{ id: FROM_FILE, label: 'Use the categories in the file' }, ...categories.map((c) => ({ id: c.id, label: c.name, raw: true })), { id: NEW, label: '+ New category' }]} />
          {where === NEW && <Field label="New category name" value={newName} maxLength={120} placeholder="For example Starters" hint="It is made when you save the import, not before." onChangeText={setNewName} />}
          <Segments label="How to bring in the dishes" value={source} onChange={setSource} options={[{ id: 'file', label: 'Upload a file' }, { id: 'paste', label: 'Paste rows' }]} />
          {source === 'file' ? (
            <Card>
              <Button kind="soft" icon="document-outline" title={upload ? 'Choose another file' : 'Choose a file'} onPress={() => void choose()} />
              {upload ? <Txt v="strong" translate="no">{upload.name}</Txt> : <Txt v="small" color="muted">Excel (.xlsx) or .csv file, up to 10 MB</Txt>}
            </Card>
          ) : <Field label="Copy rows in Excel or Google Sheets and paste them here" value={text} onChangeText={setText} multiline style={{ minHeight: 160, textAlignVertical: 'top' }}
                hint={oneCategory ? 'Without column names, use this order: name, price, veg or non-veg, description.' : 'Copy the row with the column names too.'} />}
          <Txt v="small" color="muted">An empty cell changes nothing. A new dish needs a name, a price, and Veg or Non-Veg. You see every change before anything is saved.</Txt>
          {oneCategory && !!intoName && <Txt v="small" color="muted">{`Every dish goes to ${intoName}.`}</Txt>}
          <Card>
            <Txt v="heading">Start from a template</Txt>
            <View style={{ gap: space.sm }}>
              <Button kind="outline" icon="download-outline" title="Empty template" busy={files.busy === empty} disabled={!!files.busy} onPress={() => void files.get(template(true), empty)} />
              <Button kind="outline" icon="download-outline" title={own ? 'Template with its dishes' : 'Template with common Indian dishes'} busy={files.busy === full} disabled={!!files.busy} onPress={() => void files.get(template(false), full)} />
            </View>
          </Card>
          {files.sheet}
        </>
      )}
    </Screen>
  );
}

function MatchColumns({ columns, fields, needCategory, busy, onDone }: { columns: Columns; fields: FieldName[]; needCategory: boolean; busy: boolean; onDone: (c: { headerRow: number; map: Record<string, number> }) => void }) {
  const [map, setMap] = useState(columns.map);
  const [noHeader, setNoHeader] = useState(columns.headerRow === 0);
  const options = [{ id: SKIP, label: 'Not in my file' }, ...columns.headers.map((h) => ({ id: String(h.index), label: h.text, raw: true }))];
  return (
    <Screen title="Match the columns" back footer={
      <>
        {!map.name && <Txt v="small" color="muted">{`Still needed: ${fields.find((f) => f.field === 'name')?.header ?? 'Name'}.`}</Txt>}
        <Button title="Continue" busy={busy} disabled={!map.name} onPress={() => onDone({ headerRow: noHeader ? 0 : columns.headerRow || 1, map })} />
      </>
    }>
      <Txt color="muted">Tell us which column of your file is which. Columns you leave out change nothing.</Txt>
      <Tick title="The first row is already a dish, not column names" on={noHeader} onPress={() => setNoHeader(!noHeader)} />
      {fields.filter((f) => needCategory || f.field !== 'category').map((f) => (
        <Pick key={f.field} label={f.field === 'name' ? `${f.header} (needed)` : f.header} value={String(map[f.field] ?? SKIP)} options={options}
          onChange={(v) => setMap((m) => { const next = { ...m }; if (v === SKIP) delete next[f.field]; else next[f.field] = Number(v); return next; })} />
      ))}
      {needCategory && !map.category && <Txt v="small" color="muted">Without a category column, dishes you already have are found by their name, and we ask where the new ones go.</Txt>}
    </Screen>
  );
}
