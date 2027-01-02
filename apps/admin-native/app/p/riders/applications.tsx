import { useState } from 'react';
import { Button, Card, Empty, Screen, Txt, useFeedback } from '@/components/ui';
import { ApproveSheet } from '@/components/riders/approve-sheet';
import { CallButton, Fact, saidBy } from '@/components/riders/parts';
import { api } from '@/lib/api';
import { ago, dayClock } from '@/lib/format';
import { dateToTyped } from '@/lib/map-core';
import { DIRECTORY, type Application, type Directory } from '@/lib/map-data';
import { useSession } from '@/lib/session';
import { changed, useLoad } from '@/lib/use-load';

export default function Applications() {
  const { me } = useSession();
  const { ask, toast } = useFeedback();
  const load = useLoad<Directory>(DIRECTORY, { everyMs: 15_000, on: ['riders', 'approvals'] });
  const [open, setOpen] = useState<Application | null>(null);
  const [busy, setBusy] = useState('');
  const decides = me?.role === 'SUPER_ADMIN';
  const rows = load.data?.applications ?? [];

  const reject = async (a: Application) => {
    const reason = await ask({ title: `Reject the application of ${a.name}?`, body: 'The person can apply again later.', yes: 'Reject', danger: true, reason: { label: 'Reason', max: 300 } });
    if (reason === null) return;
    setBusy(a.id);
    try { await api(`/api/platform/rider-applications/${a.id}/reject`, { json: { reason } }); toast('Rejected'); } catch (e) { toast(saidBy(e), 'danger'); }
    setBusy('');
    changed('riders', 'approvals');
    void load.reload();
  };

  return (
    <Screen back title="People who want to ride" load={load}>
      {!rows.length && <Empty title="No applications wait" />}
      {rows.map((a) => (
        <Card key={a.id}>
          <Txt v="heading" translate="no">{a.name}</Txt>
          <Txt v="small" color="muted">{ago(a.createdAt)}</Txt>
          <Fact label="Phone" raw>{a.phone}</Fact>
          <Fact label="Vehicle" raw>{[a.vehicleType, a.vehicleNumber].filter(Boolean).join(' ')}</Fact>
          {a.preferredZone ? <Fact label="Area" raw>{a.preferredZone}</Fact> : null}
          {a.restaurantName ? <Fact label="Restaurant" raw>{a.restaurantName}</Fact> : null}
          {a.dateOfBirth ? <Fact label="Date of birth">{dateToTyped(a.dateOfBirth)}</Fact> : null}
          <Fact label="Rider agreement">{a.agreementAt ? `Accepted ${dayClock(a.agreementAt)}` : 'Not accepted yet'}</Fact>
          {a.notes ? <Txt translate="no">{a.notes}</Txt> : null}
          <CallButton phone={a.phone} title="Call this person" />
          {decides && <Button icon="checkmark" title="Approve" disabled={!!busy} onPress={() => setOpen(a)} />}
          {decides && <Button kind="outline" icon="close" title="Reject" busy={busy === a.id} disabled={!!busy} onPress={() => void reject(a)} />}
        </Card>
      ))}
      {open && <ApproveSheet name={open.name} known={open.dateOfBirth} onClose={() => setOpen(null)} approve={async (dateOfBirth) => {
        await api(`/api/platform/rider-applications/${open.id}/approve`, { json: { dateOfBirth } });
        setOpen(null);
        toast('Rider approved. Please call the rider to tell them.');
        changed('riders', 'approvals');
        void load.reload();
      }} />}
    </Screen>
  );
}
