import { useState } from 'react';
import { Segments } from '@/components/menu/parts';
import { big, useSteps } from '@/components/people/parts';
import { readMobile, roleLabel } from '@/components/people/rules';
import { Badge, Button, Card, Empty, Field, Screen, Sheet, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { day } from '@/lib/format';
import { useLoad } from '@/lib/use-load';

interface Account { id: string; phone: string | null; name: string | null; role: string; createdAt: string; deletedAt: string | null; suspendedAt: string | null }
const PATH = '/api/platform/users/test-accounts';

export default function TestAccounts() {
  const load = useLoad<{ accounts: Account[] }>(PATH);
  const { busy, guard, toast } = useSteps(load.reload);
  const [adding, setAdding] = useState(false);
  const [role, setRole] = useState<'RIDER' | 'CUSTOMER'>('RIDER');
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [old, setOld] = useState(false);
  const phone = readMobile(text);
  const active = (load.data?.accounts ?? []).filter((a) => !a.deletedAt);
  const removed = (load.data?.accounts ?? []).filter((a) => a.deletedAt);

  const create = async () => {
    setAdding(false);
    const done = await guard('create', { title: `Create the test account ${phone}?`, body: 'Its sign-in code shows on the screen, without an SMS. Anyone who knows this number can sign in as it until you delete it.', yes: 'Create it' }, async () => {
      const r = await api<{ message?: string }>(PATH, { json: { phone, role, name: name.trim() || undefined } });
      toast(r?.message ?? 'Done');
    });
    if (done) { setText(''); setName(''); }
  };
  const remove = (a: Account) => guard(a.id, { title: `Delete the test account ${a.phone}?`, body: 'It gets no more codes on the screen, is signed out everywhere and can no longer sign in. This cannot be undone.', yes: 'Delete it', danger: true }, async () => {
    const r = await api<{ message?: string }>(PATH, { method: 'DELETE', json: { phone: a.phone } });
    toast(r?.message ?? 'Done');
  });

  return (
    <Screen title="Test accounts" back load={load} footer={<Button icon="person-add" title="Create a test account" busy={busy === 'create'} disabled={!!busy} onPress={() => setAdding(true)} />}>
      <Card tone="warning">
        <Txt v="strong" color="warning">Anyone who knows the number of a test account can sign in as it.</Txt>
        <Txt v="small">The sign-in code shows on the screen. Use numbers that nobody uses or can guess, and delete every test account before launch.</Txt>
      </Card>
      {active.length === 0 && <Empty icon="flask-outline" title="No test accounts" />}
      {active.map((a) => (
        <Card key={a.id}>
          <Txt v="heading" num translate="no">{a.phone}</Txt>
          {a.name ? <Txt translate="no">{a.name}</Txt> : null}
          <Txt v="small" color="muted">{`${roleLabel(a.role)}, made on ${day(a.createdAt)}`}</Txt>
          {a.suspendedAt && <Badge text="Suspended" tone="danger" icon="ban" />}
          <Button kind="outline" icon="trash" title="Delete" busy={busy === a.id} disabled={!!busy} onPress={() => void remove(a)} />
        </Card>
      ))}
      {removed.length > 0 && <Button kind="plain" style={big} icon={old ? 'chevron-up' : 'chevron-down'} title={`Deleted accounts: ${removed.length}`} onPress={() => setOld(!old)} />}
      {old && <Card>{removed.map((a) => <Txt key={a.id} v="small" color="muted">{`${a.phone}, ${roleLabel(a.role)}, deleted on ${day(a.deletedAt!)}`}</Txt>)}</Card>}
      <Sheet open={adding} onClose={() => setAdding(false)} title="Create a test account">
        <Segments label="Kind" value={role} onChange={setRole} options={[{ id: 'RIDER', label: 'Rider' }, { id: 'CUSTOMER', label: 'Customer' }]} />
        <Field label="Mobile number" value={text} onChangeText={setText} keyboardType="phone-pad" maxLength={16} placeholder="+91" error={text.replace(/\D/g, '').length >= 10 && !phone ? 'Type an Indian mobile number of 10 digits' : null} />
        <Txt v="small" color="muted">It must not belong to a real customer, rider or staff account. Those are refused.</Txt>
        <Field label="Name (optional)" value={name} onChangeText={setName} maxLength={80} placeholder={role === 'RIDER' ? 'Flavrly Test Rider' : 'Flavrly Test Customer'} />
        <Button title="Continue" disabled={!phone} onPress={() => void create()} />
      </Sheet>
    </Screen>
  );
}
