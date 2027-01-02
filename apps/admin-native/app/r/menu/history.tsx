import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Empty, Screen, Txt, useFeedback } from '@/components/ui';
import { ChangeList, type Entry } from '@/components/menu/change-list';
import { Note, useUnsaved } from '@/components/menu/parts';
import { api, ApiError } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { saidBy, useMenu } from '@/lib/menu';
import { refusalReason } from '@/lib/menu-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Change { id: string; summary: string; who: string | null; createdAt: string }
interface Undo { id: string; summary: string; entries: Entry[]; notes: string[]; editedCount: number }

export default function History() {
  const { toast } = useFeedback();
  const { load, menu } = useMenu();
  const list = useLoad<{ changes: Change[] }>(menu?.branchId ? `/api/admin/menu/history?branchId=${menu.branchId}` : null, { everyMs: 30_000, on: 'menu' });
  const [undo, setUndo] = useState<Undo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useUnsaved(false, undo && !busy ? () => setUndo(null) : null);
  const changes = list.data?.changes ?? [];

  async function look(id: string) {
    setBusy(id);
    try { setUndo({ ...(await api<Omit<Undo, 'id'>>(`/api/admin/menu/history/${id}?branchId=${menu!.branchId}`)), id }); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }
  async function confirm(u: Undo) {
    setBusy(u.id);
    try {
      await api(`/api/admin/menu/history/${u.id}`, { json: { branchId: menu!.branchId, editedCount: u.editedCount }, timeoutMs: 60_000 });
      toast('Undone. This is in History too, so you can undo the undo.');
      setUndo(null);
      await Promise.all([list.reload(), load.reload()]);
    } catch (e) {
      toast(saidBy(e), 'danger');
      if (e instanceof ApiError && refusalReason(e.body) === 'preview_changed') await look(u.id);
    } finally { setBusy(null); }
  }

  if (undo) {
    return (
      <Screen key="undo" title="Undo this change?" back footer={<Button busy={!!busy} disabled={undo.entries.length === 0} title={undo.entries.length === 0 ? 'Nothing left to undo' : 'Undo'} onPress={() => void confirm(undo)} />}>
        <Txt v="heading" translate="no">{undo.summary}</Txt>
        <Txt color="muted">This is what undoing it does:</Txt>
        {undo.editedCount > 0 && <Note>{`${undo.editedCount === 1 ? '1 dish or category was' : `${undo.editedCount} dishes or categories were`} changed again after this. Undoing takes those later changes back too, where they touch the same details.`}</Note>}
        {undo.notes.map((n) => <Txt key={n} v="small" color="muted">{n}</Txt>)}
        <ChangeList entries={undo.entries} />
      </Screen>
    );
  }
  return (
    <Screen key="list" title="History and undo" back load={load.data ? list : load}>
      <Txt color="muted">Your last 20 bulk changes, kept for 30 days. Changes to a single dish are not listed.</Txt>
      {changes.length === 0 && <Empty icon="time-outline" title="No bulk changes yet" />}
      {changes.map((x) => (
        <Card key={x.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ flex: 1 }}><Txt v="strong" translate="no">{x.summary}</Txt><Txt v="small" color="muted" translate="no">{[dayClock(x.createdAt), x.who].filter(Boolean).join(', ')}</Txt></View>
            <Button small kind="outline" title="Undo" busy={busy === x.id} disabled={!!busy} onPress={() => void look(x.id)} style={{ minHeight: 48 }} />
          </View>
        </Card>
      ))}
    </Screen>
  );
}
