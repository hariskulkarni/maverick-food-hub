import { useState } from 'react';
import { View } from 'react-native';
import { useSend, useSure } from '@/components/money/parts';
import { usePg } from '@/components/money/pg';
import { Fact } from '@/components/riders/parts';
import { Badge, Button, Card, Empty, Field, Screen, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { rupees, type PgRefund } from '@/lib/money';
import { space } from '@/lib/theme';

export default function PgRefunds() {
  const load = usePg();
  const sure = useSure();
  const { busy, send } = useSend(load.reload);
  const [form, setForm] = useState<{ id: string; reference: string; note: string } | null>(null);
  const post = (r: PgRefund, json: object, ok: string) => send(r.refundId, `/api/admin/pg/refunds/${r.refundId}`, { json }, ok);

  async function approve(r: PgRefund) {
    if ((await sure('Confirm approving a refund', { title: `Approve the refund of ${rupees(r.amountPaise)}?`, body: `Order ${r.orderCode ?? '—'}. After this the money may be sent to the customer.`, yes: 'Approve' })) === null) return;
    await post(r, { action: 'APPROVE' }, 'Refund approved.');
  }
  async function sent(r: PgRefund) {
    if (!form) return;
    if ((await sure('Confirm a refund that was sent', { title: `Record ${rupees(r.amountPaise)} as sent?`, body: `Order ${r.orderCode ?? '—'}. Do this only after the money has left your account.`, yes: 'Record as sent' })) === null) return;
    const wallet = r.method === 'WALLET';
    if (await post(r, { action: 'COMPLETE', bankReference: wallet ? undefined : form.reference.trim() || undefined, note: form.note.trim() }, 'Refund recorded as sent.')) setForm(null);
  }
  async function failed(r: PgRefund) {
    const reason = await sure('Confirm a refund that failed', { title: `Mark the refund of ${rupees(r.amountPaise)} as failed?`, body: `Order ${r.orderCode ?? '—'}. The customer has not received this money.`, yes: 'Mark failed', danger: true, reason: { label: 'Why did the refund fail?' } });
    if (reason !== null) await post(r, { action: 'FAIL', reason: reason.trim() }, 'Refund marked failed.');
  }

  return (
    <Screen title="Refunds to send" back load={load}>
      <Txt color="muted">Send the money from your bank account, then record the refund reference of the bank here. A second admin must approve each refund first.</Txt>
      {load.data?.refunds.length === 0 && <Empty title="No pending refunds." />}
      {load.data?.refunds.map((r) => (
        <Card key={r.refundId}>
          <View style={{ flexDirection: 'row', gap: space.sm }}><Txt v="heading" translate="no" style={{ flex: 1 }}>{r.orderCode ?? '—'}</Txt><Txt v="heading" num>{rupees(r.amountPaise)}</Txt></View>
          <Badge text={r.approved ? 'Approved' : 'Needs approval'} tone={r.approved ? 'success' : 'warning'} icon={r.approved ? 'checkmark' : 'time-outline'} />
          {r.method === 'WALLET' ? <Txt>Wallet credit</Txt> : r.destinationRef ? <Fact label="Bank refund to" raw>{r.destinationRef}</Fact> : <Txt>Bank refund. Ask the customer for a UPI ID.</Txt>}
          {r.reason && <Txt v="small" translate="no">{r.reason}</Txt>}
          <Txt v="small" color="muted">{dayClock(r.createdAt)}</Txt>
          {!r.approved && (r.mine
            ? <Txt v="small" color="muted">You asked for this refund, so another admin must approve it.</Txt>
            : <Button title="Approve" icon="checkmark" busy={busy === r.refundId} disabled={!!busy} onPress={() => void approve(r)} />)}
          {form?.id === r.refundId ? (
            <>
              {r.method !== 'WALLET' && <Field label="Refund reference of the bank (UTR / RRN)" value={form.reference} onChangeText={(reference) => setForm({ ...form, reference })} autoCapitalize="characters" autoCorrect={false} autoComplete="off" />}
              <Field label="What you checked, and where the proof is" value={form.note} onChangeText={(note) => setForm({ ...form, note })} multiline />
              <Button title="Record as sent" busy={busy === r.refundId} disabled={!!busy || !form.note.trim() || (r.method !== 'WALLET' && !form.reference.trim())} onPress={() => void sent(r)} />
              <Button kind="plain" title="Cancel" disabled={!!busy} onPress={() => setForm(null)} />
            </>
          ) : r.approved && <Button title="I sent the money" icon="send-outline" disabled={!!busy} onPress={() => setForm({ id: r.refundId, reference: '', note: '' })} />}
          <Button kind="outline" title="The refund failed" disabled={!!busy} onPress={() => void failed(r)} />
        </Card>
      ))}
    </Screen>
  );
}
