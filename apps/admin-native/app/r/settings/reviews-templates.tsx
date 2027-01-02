import { useState } from 'react';
import { Button, Card, Empty, Field, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { FormSheet } from '@/components/menu/parts';
import { api } from '@/lib/api';
import { checkReplySafety } from '@/lib/guests-reply-safety';
import { renderTemplate } from '@/lib/guests-templates';
import { saidBy } from '@/lib/menu';
import { useOwn } from '@/lib/settings';

interface Template { id: string; name: string; body: string }
const PATH = '/api/admin/reviews/templates';

export default function ReplyTemplates() {
  const load = useOwn<{ templates: Template[] }>(PATH);
  const { ask, toast } = useFeedback();
  const [edit, setEdit] = useState<{ id: string | null; name: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = load.data?.templates ?? [];
  const before = list.find((t) => t.id === edit?.id);
  const dirty = !!edit && (edit.name !== (before?.name ?? '') || edit.body !== (before?.body ?? ''));
  // The same check as the server's, with a made-up guest in place of {name} and {dish}.
  const issues = edit ? checkReplySafety(renderTemplate(edit.body, { name: 'Guest', dish: 'dish' })) : [];

  async function run(work: () => Promise<unknown>, said: string, inSheet?: boolean) {
    setBusy(true); setError(null);
    try { await work(); setEdit(null); toast(said); await load.reload(); } catch (e) { if (inSheet) setError(saidBy(e)); else toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }
  async function remove(t: Template) {
    setEdit(null);
    if ((await ask({ title: `Delete ${t.name}?`, body: 'Replies already posted stay as they are.', yes: 'Delete', no: 'Keep it', danger: true })) !== null) await run(() => api(`${PATH}/${t.id}`, { method: 'DELETE' }), 'Deleted');
  }
  const open = (t: Template | null) => { setError(null); setEdit(t ? { ...t } : { id: null, name: '', body: '' }); };

  return (
    <Screen title="Ready-made replies" back load={load} footer={<Button icon="add" title="New reply" disabled={list.length >= 30} onPress={() => open(null)} />}>
      <Txt color="muted">{'Texts you can use when you answer a review. {name} becomes the name of the guest, {dish} the dish.'}</Txt>
      {!list.length ? <Empty icon="document-text-outline" title="No ready-made reply yet" action={<Button kind="soft" title="Add three to start with" busy={busy} onPress={() => void run(() => api(PATH, { json: { starter: true } }), 'Added')} />} />
        : <Card>{list.map((t) => <Row key={t.id} raw title={t.name} sub={t.body} onPress={() => open(t)} />)}</Card>}
      <FormSheet open={!!edit} title={edit?.id ? 'Change the reply' : 'New reply'} dirty={dirty} busy={busy} canSave={dirty && !!edit?.name.trim() && !!edit.body.trim() && !issues.length} error={error} onClose={() => setEdit(null)}
        onSave={() => edit && void run(() => api(edit.id ? `${PATH}/${edit.id}` : PATH, { method: edit.id ? 'PATCH' : 'POST', json: { name: edit.name, body: edit.body } }), 'Saved', true)}>
        {edit && (
          <>
            <Field label="Name" value={edit.name} maxLength={60} onChangeText={(name) => setEdit({ ...edit, name })} />
            <Field label="Text" value={edit.body} multiline maxLength={1500} error={issues.map((i) => i.message).join(' ') || null} onChangeText={(body) => setEdit({ ...edit, body })} />
            {before && <Button kind="plain" icon="trash-outline" title="Delete" onPress={() => void remove(before)} />}
          </>
        )}
      </FormSheet>
    </Screen>
  );
}
