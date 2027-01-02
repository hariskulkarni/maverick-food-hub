import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { KycPicture, type KycDoc } from '@/components/fleet/kyc';
import { Badges, useRun } from '@/components/fleet/parts';
import { Note } from '@/components/menu/parts';
import { CallButton, Fact, saidBy } from '@/components/riders/parts';
import { Badge, Button, Card, Field, Row, Screen, Sheet, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { confirmOwner, useSecret } from '@/lib/app-lock';
import { isExpired, KYC_STATUS, KYC_TYPE, maskNumber } from '@/lib/fleet';
import { day, dayClock } from '@/lib/format';
import { dateFromTyped, dateToTyped } from '@/lib/map-core';
import { changed, useLoad } from '@/lib/use-load';

export default function Document() {
  useSecret('kyc');
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const [approving, setApproving] = useState(false);
  const load = useLoad<{ document: KycDoc }>(`/api/platform/kyc/${id}`, { everyMs: 30_000, on: 'approvals' });
  const d = load.data?.document;
  const pending = d?.status === 'PENDING';
  const label = d ? KYC_TYPE[d.type] ?? d.type : '';
  const isPicture = !!d?.fileMimeType?.startsWith('image/');

  const sure = async (title: string) => {
    const no = await confirmOwner(title);
    if (no) toast(no, 'danger');
    return no === null;
  };
  const send = (json: object) => api(`/api/platform/kyc/${id}`, { method: 'PATCH', json });
  const reject = async () => {
    const rejectionReason = await ask({ title: 'Reject this document?', body: 'The rider sees the reason and can send a new one.', yes: 'Reject', danger: true, reason: { label: 'Reason for the rider', max: 500 } });
    if (rejectionReason === null || !(await sure('Reject a rider document'))) return;
    await run('reject', async () => { await send({ action: 'reject', rejectionReason }); return 'Rejected'; });
    changed('approvals', 'riders');
    void load.reload();
  };
  const expire = async () => {
    if ((await ask({ title: 'Mark this document as expired?', body: 'The rider has to send a new one. With the document check on, the rider gets no new orders until then.', yes: 'Mark expired', danger: true })) === null || !(await sure('Mark a rider document as expired'))) return;
    await run('expire', async () => { await send({ action: 'mark-expired' }); return 'Marked as expired'; });
    changed('approvals', 'riders');
    void load.reload();
  };

  return (
    <Screen back title={label || 'Document'} load={load}
      footer={pending ? (
        <>
          <Button icon="checkmark" title="Approve" disabled={!!busy} onPress={() => setApproving(true)} />
          <Button kind="danger" icon="close" title="Reject" busy={busy === 'reject'} disabled={!!busy} onPress={() => void reject()} />
        </>
      ) : undefined}>
      {d && (
        <>
          <Txt v="title" translate="no">{d.rider.user.name ?? 'Rider'}</Txt>
          <Badges>
            <Badge text={KYC_STATUS[d.status]?.text ?? d.status} tone={KYC_STATUS[d.status]?.tone} />
            {d.status !== 'EXPIRED' && isExpired(d.expiresOn) && <Badge text="Past its last day" tone="danger" icon="alert-circle" />}
          </Badges>
          {isPicture ? <KycPicture id={d.id} type={d.fileMimeType!} label={label} />
            : <Note>This file is not a picture, and this app shows only pictures. Approve it only if you have seen it.</Note>}
          <Card>
            <Fact label="Number" raw>{maskNumber(d.type, d.numberLast4)}</Fact>
            <Fact label="Issued on">{d.issuedOn ? day(d.issuedOn) : '—'}</Fact>
            <Fact label="Valid until">{d.expiresOn ? day(d.expiresOn) : '—'}</Fact>
            <Fact label="Sent by the rider">{dayClock(d.submittedAt)}</Fact>
            <Fact label="Vehicle" raw>{[d.rider.vehicleType, d.rider.vehicleNumber].filter(Boolean).join(' ') || '—'}</Fact>
            <Fact label="File" raw>{d.fileName ?? '—'}</Fact>
          </Card>
          {d.reviewedAt && (
            <Card>
              <Txt v="heading" accessibilityRole="header">Decision</Txt>
              <Fact label="When">{dayClock(d.reviewedAt)}</Fact>
              {d.reviewedBy ? <Fact label="Decided by" raw>{d.reviewedBy}</Fact> : null}
              {d.rejectionReason ? <Txt translate="no">{d.rejectionReason}</Txt> : null}
            </Card>
          )}
          <CallButton phone={d.rider.user.phone} />
          <Card><Row icon="person" title="Open this rider" onPress={() => router.push(`/p/riders/${d.rider.id}` as never)} /></Card>
          {!pending && d.status !== 'EXPIRED' && <Button kind="outline" icon="time" title="Mark expired" busy={busy === 'expire'} disabled={!!busy} onPress={() => void expire()} />}
          <Txt v="small" color="muted">Every decision is written in the activity log.</Txt>
          {approving && (
            <Approve known={d.dateOfBirth} onClose={() => setApproving(false)} sure={() => sure('Approve a rider document')}
              send={async (dateOfBirth) => { await send({ action: 'approve', dateOfBirth }); setApproving(false); toast('Approved'); changed('approvals', 'riders'); void load.reload(); }} />
          )}
        </>
      )}
    </Screen>
  );
}

function Approve({ known, onClose, sure, send }: { known?: string | null; onClose: () => void; sure: () => Promise<boolean>; send: (dateOfBirth: string) => Promise<void> }) {
  const [typed, setTyped] = useState(dateToTyped(known));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    const date = dateFromTyped(typed);
    if (!date) return setError('Enter the date as day, month, year. Example: 02/04/1999');
    setBusy(true);
    try { if (await sure()) await send(date); } catch (e) { setError(saidBy(e)); }
    setBusy(false);
  };
  return (
    <Sheet open onClose={onClose} busy={busy} title="Approve this document?">
      <Txt color="muted">Compare the date of birth with the ID document, and correct it if needed. Nothing can be approved without it, or for a rider under 18.</Txt>
      <Field label="Date of birth (day/month/year)" value={typed} onChangeText={(v) => { setTyped(v); setError(''); }} error={error} keyboardType="numbers-and-punctuation" maxLength={10} autoComplete="off" />
      <Button icon="checkmark" title="Approve" busy={busy} onPress={() => void go()} />
    </Sheet>
  );
}
