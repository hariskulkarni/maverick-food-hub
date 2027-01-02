import { useState } from 'react';
import { View } from 'react-native';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { Note, Pick, useUnsaved } from '@/components/menu/parts';
import { usePg } from '@/components/money/pg';
import { Fact, saidBy } from '@/components/riders/parts';
import { Badge, Button, Card, Empty, Screen, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { DATE_FORMATS, guessColumns, MAX_STATEMENT_BYTES, STATEMENT_FIELDS, statementColumns, words, type StatementField } from '@/lib/money';
import { space } from '@/lib/theme';

interface Result { duplicateFile: boolean; insertedCount: number; duplicateCount: number; conflictCount: number; rejectedCount: number; rejected: { line: number; reason: string }[] }

export default function StatementUpload() {
  const load = usePg();
  const { toast } = useFeedback();
  const accounts = load.data?.accounts ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const account = chosen ?? accounts[0]?.id ?? null;
  const [file, setFile] = useState<{ name: string; content: string; columns: string[] } | null>(null);
  const [map, setMap] = useState<Partial<Record<StatementField, string>>>({});
  const [dates, setDates] = useState(DATE_FORMATS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  useUnsaved(!!file);

  async function choose() {
    setError(null);
    // Banks and file apps give a CSV many types, so every file may be chosen and the content decides.
    const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true }).catch(() => null);
    const a = r?.assets?.[0];
    if (!a) return;
    const copy = new File(a.uri);
    try {
      if ((a.size ?? copy.size ?? 0) > MAX_STATEMENT_BYTES) { setError('File is larger than 2 MB. Export a shorter date range.'); return; }
      const content = await copy.text();
      const columns = statementColumns(content);
      if (columns.length === 0) { setError('Could not find a header row with a date column. Is this a CSV statement?'); return; }
      setResult(null);
      setFile({ name: a.name, content, columns });
      setMap(guessColumns(columns));
    } catch { setError('The file could not be read. Choose it again.'); } finally {
      try { copy.delete(); } catch { /* Android clears the cache itself */ }
    }
  }
  async function upload() {
    if (!file || !account || busy) return;
    const missing = STATEMENT_FIELDS.find((f) => f.required && !map[f.key]);
    if (missing) { setError(`Choose the column: ${missing.label}`); return; }
    setBusy(true);
    setError(null);
    try {
      const d = await api<Result>('/api/admin/pg/statements', { json: { receivingAccountId: account, fileName: file.name, content: file.content, mapping: { ...map, dateFormat: dates } }, timeoutMs: 120_000 });
      setResult(d);
      setFile(null);
      toast(d.duplicateFile ? 'This file was already imported.' : `New rows imported: ${d.insertedCount}`);
    } catch (e) { setError(saidBy(e)); } finally { await load.reload(); setBusy(false); }
  }

  return (
    <Screen title="Bank statement" back load={load} footer={file ? <Button title="Import statement" icon="cloud-upload-outline" busy={busy} onPress={() => void upload()} /> : undefined}>
      <Txt color="muted">Export your account statement as CSV from net banking. Credits are matched to payments by UTR and exact amount. The same file or the same days again are safe: doubles are skipped.</Txt>
      {load.data && accounts.length === 0 && <Empty icon="business-outline" title="No receiving account yet." />}
      {accounts.length > 0 && (
        <Card>
          <Pick label="Receiving account" value={account} options={accounts.map((a) => ({ id: a.id, label: a.vpa, sub: words(a.status), raw: true }))} onChange={setChosen} />
          {file && <Fact label="File" raw>{file.name}</Fact>}
          <Button kind={file ? 'outline' : 'primary'} icon="document-outline" title={file ? 'Choose another file' : 'Choose the CSV file'} disabled={busy} onPress={() => void choose()} />
        </Card>
      )}
      {error && <Note tone="danger">{error}</Note>}
      {file && (
        <Card>
          <Txt v="heading">Which column is what?</Txt>
          {STATEMENT_FIELDS.map((f) => (
            <Pick key={f.key} label={f.required ? f.label : `${f.label} (optional)`} value={map[f.key] ?? ''} placeholder="Choose the column"
              options={[...(f.required ? [] : [{ id: '', label: 'Not in the file' }]), ...file.columns.map((x) => ({ id: x, label: x, raw: true }))]} onChange={(v) => setMap({ ...map, [f.key]: v || undefined })} />
          ))}
          <Pick label="Date format" value={dates} options={DATE_FORMATS.map((x) => ({ id: x, label: x, raw: true }))} onChange={setDates} />
        </Card>
      )}
      {result && (
        <Card>
          <Txt v="heading" accessibilityLiveRegion="polite">{result.duplicateFile ? 'This exact file was imported before. Nothing new was added.' : 'Statement imported'}</Txt>
          {!result.duplicateFile && (
            <>
              <Fact label="New rows">{String(result.insertedCount)}</Fact>
              <Fact label="Doubles skipped">{String(result.duplicateCount)}</Fact>
              <Fact label="Doubles that differ">{String(result.conflictCount)}</Fact>
              <Fact label="Rejected">{String(result.rejectedCount)}</Fact>
            </>
          )}
          {result.rejected.slice(0, 50).map((r) => <Txt key={`${r.line}-${r.reason}`} v="small" color="muted">{`Line ${r.line}: ${r.reason}`}</Txt>)}
        </Card>
      )}
      {!!load.data?.imports.length && <Txt v="heading" accessibilityRole="header">Recent imports</Txt>}
      {load.data?.imports.map((i) => (
        <Card key={i.id}>
          <Txt v="strong" translate="no">{i.fileName}</Txt>
          <Txt v="small" color="muted">{`${i.insertedCount} new, ${i.duplicateCount} doubles, ${i.rejectedCount} rejected`}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><Badge text={words(i.status)} /><Txt v="small" color="muted">{dayClock(i.createdAt)}</Txt></View>
        </Card>
      ))}
    </Screen>
  );
}
