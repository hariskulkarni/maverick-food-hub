import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { PosterCard } from '@/components/guests/poster';
import { FormSheet, Note, Pick } from '@/components/menu/parts';
import { useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Empty, Field, IconButton, Screen, Sheet, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Table { id: string; branchId: string; name: string; capacity: number; sortOrder: number; isActive: boolean }
interface Tables { dineInEnabled: boolean; branches: { id: string; name: string }[]; tables: Table[] }
interface Qr { table: { name: string; branch: string }; qr: { code: string; url: string; png: string; scanCount: number } }
interface Form { id: string | null; branchId: string; name: string; seats: string; order: string; active: boolean }

const whole = (text: string, min: number, max: number) => { const n = Number(text); return /^\d+$/.test(text.trim()) && n >= min && n <= max ? n : null; };

export default function TablesScreen() {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { me } = useSession();
  const load = useLoad<Tables>('/api/app/admin/guests/tables', { everyMs: 60_000 });
  const d = load.data;
  const [form, setForm] = useState<Form | null>(null);
  const [first, setFirst] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<Qr | null>(null);

  const start = (f: Form) => { setError(null); setFirst(JSON.stringify(f)); setForm(f); };
  const add = () => start({ id: null, branchId: d?.branches[0]?.id ?? '', name: '', seats: '2', order: '0', active: true });
  const canAdd = !!d?.branches.length;
  useQuickActions([
    ...(canAdd ? [{ icon: 'add' as const, label: 'Add a table', onPress: add }] : []),
    { icon: 'calendar', label: 'Reservations', onPress: () => router.push('/r/guests/reservations') },
  ]);

  const seats = form ? whole(form.seats, 1, 100) : null;
  const order = form ? whole(form.order, 0, 9999) : null;

  async function save() {
    if (!form || seats === null || order === null) return;
    setBusy('save');
    setError(null);
    try {
      const body = { name: form.name.trim(), capacity: seats, sortOrder: order, isActive: form.active };
      await (form.id ? api(`/api/admin/tables/${form.id}`, { method: 'PATCH', json: body }) : api('/api/admin/tables', { json: { ...body, branchId: form.branchId } }));
      setForm(null);
      toast(form.id ? 'Table updated' : 'Table added');
      await load.reload();
    } catch (e) { setError(saidBy(e)); } finally { setBusy(null); }
  }

  async function toggle(t: Table) {
    if (t.isActive && (await ask({ title: `Switch off table ${t.name}?`, body: 'Guests can no longer reserve it. You can switch it on again.', yes: 'Switch off', danger: true })) === null) return;
    setBusy(t.id);
    try {
      await (t.isActive ? api(`/api/admin/tables/${t.id}`, { method: 'DELETE' }) : api(`/api/admin/tables/${t.id}`, { method: 'PATCH', json: { isActive: true } }));
      toast(t.isActive ? 'Table switched off' : 'Table switched on');
    } catch (e) { toast(saidBy(e), 'danger'); }
    await load.reload();
    setBusy(null);
  }

  async function showQr(t: Table) {
    setBusy(`qr${t.id}`);
    try { setQr(await api<Qr>(`/api/app/admin/guests/tables/${t.id}/qr`, { method: 'POST' })); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }

  const restaurant = me?.restaurants.find((r) => r.id === me.activeRestaurantId)?.name ?? '';
  return (
    <Screen title="Tables" sub="Tables guests can reserve" back load={load} right={canAdd ? <IconButton icon="add" tone="primary" label="Add a table" onPress={add} /> : undefined}>
      {d && !d.dineInEnabled && canAdd && <Note>Dine-in reservations are turned off. You can turn them on in the settings of the restaurant, under Order flow.</Note>}
      {d && !canAdd && <Empty icon="business-outline" title="No branch yet" body="Add a branch first. Tables belong to a branch." action={<Button title="Open branches" onPress={() => router.push('/r/branches')} />} />}
      {canAdd && d.tables.length === 0 && <Empty icon="grid-outline" title="No tables yet" body="Add the tables that guests can reserve." action={<Button icon="add" title="Add a table" onPress={add} />} />}
      {d?.branches.map((b) => {
        const mine = d.tables.filter((t) => t.branchId === b.id);
        return mine.length === 0 ? null : (
          <View key={b.id} style={{ gap: space.md }}>
            {d.branches.length > 1 && <Txt v="heading" translate="no" accessibilityRole="header">{b.name}</Txt>}
            {mine.map((t) => (
              <Card key={t.id}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <View style={{ flex: 1 }}>
                    <Txt v="heading" translate="no">{t.name}</Txt>
                    <Txt v="small" color="muted">{`${t.capacity} seats`}</Txt>
                  </View>
                  <Badge text={t.isActive ? 'Active' : 'Switched off'} tone={t.isActive ? 'success' : 'neutral'} />
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {t.isActive && <Button kind="soft" icon="qr-code-outline" title="QR code" busy={busy === `qr${t.id}`} disabled={!!busy} onPress={() => void showQr(t)} small style={{ minHeight: 48, flexGrow: 1 }} />}
                  <Button kind="outline" icon="create-outline" title="Edit" disabled={!!busy} onPress={() => start({ id: t.id, branchId: t.branchId, name: t.name, seats: String(t.capacity), order: String(t.sortOrder), active: t.isActive })} small style={{ minHeight: 48, flexGrow: 1 }} />
                  <Button kind="outline" title={t.isActive ? 'Switch off' : 'Switch on'} busy={busy === t.id} disabled={!!busy} onPress={() => void toggle(t)} small style={{ minHeight: 48, flexGrow: 1 }} />
                </View>
              </Card>
            ))}
          </View>
        );
      })}

      <FormSheet open={!!form} title={form?.id ? 'Edit table' : 'Add a table'} dirty={!!form && JSON.stringify(form) !== first} busy={busy === 'save'} error={error} canSave={!!form?.name.trim() && seats !== null && order !== null} onSave={() => void save()} onClose={() => setForm(null)}>
        {form && (
          <>
            {!form.id && (d?.branches.length ?? 0) > 1 && <Pick label="Branch" value={form.branchId} options={d!.branches.map((b) => ({ id: b.id, label: b.name, raw: true }))} onChange={(branchId) => setForm({ ...form, branchId })} />}
            <Field label="Name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} maxLength={60} placeholder="T1, Window 4, Patio A" />
            <Field label="Seats" value={form.seats} onChangeText={(v) => setForm({ ...form, seats: v })} keyboardType="number-pad" maxLength={3} error={seats === null ? 'Seats must be a whole number from 1 to 100.' : null} />
            <Field label="Place in the list" value={form.order} onChangeText={(v) => setForm({ ...form, order: v })} keyboardType="number-pad" maxLength={4} hint="Lower numbers come first." error={order === null ? 'Type a whole number from 0 to 9999.' : null} />
            <Toggle title="Active" sub="Guests can reserve this table" value={form.active} onChange={(active) => setForm({ ...form, active })} />
          </>
        )}
      </FormSheet>
      <Sheet open={!!qr} onClose={() => setQr(null)} title={`QR code of table ${qr?.table.name ?? ''}`}>
        {qr && (
          <>
            <Txt color="muted">{`Opens your menu for this branch. Scanned ${qr.qr.scanCount} times so far.`}</Txt>
            <PosterCard file={`table-${qr.qr.code}`} poster={{ name: restaurant, title: `Table ${qr.table.name}`, body: 'Scan to see the menu and order.', footer: qr.table.branch, png: qr.qr.png, url: qr.qr.url }} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}
