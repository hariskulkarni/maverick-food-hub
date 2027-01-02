import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Line, useAct, useSuperAdmin } from '@/components/platform-money';
import { Badge, Button, Card, Empty, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { isUtr, PAYOUT, payoutOpen, rupees, type RiderPayouts } from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function Payout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad<RiderPayouts>('/api/app/admin/money/rider-payouts');
  const r = load.data?.rows.find((x) => x.id === id);
  const { act, busy, notice } = useAct(load.reload);
  const { toast } = useFeedback();
  const mayAct = useSuperAdmin();
  const [utr, setUtr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  if (!r) return <Screen title="Withdrawal" back load={load}>{load.data && <Empty title="This withdrawal is not in the list any more" />}</Screen>;

  const reference = (utr ?? r.reference ?? '').trim();
  const who = r.rider.name ?? r.rider.phone ?? 'the rider';
  const to = r.upiId ? `${r.method} (${r.upiId})` : r.method;
  const settle = (status: 'PAID' | 'FAILED') => act({
    id: status, path: `/api/platform/rider-payouts/${r.id}`, method: 'PATCH', json: { status, reference: reference || undefined, note: (note ?? r.note ?? '').trim() || undefined },
    ask: status === 'PAID'
      ? { title: `Mark ${rupees(r.amount)} as paid?`, body: `To ${who} by ${to}, UTR ${reference}. Only if the money has left your bank. This is final and cannot be undone.`, yes: 'Mark as paid' }
      : { title: `Mark ${rupees(r.amount)} as failed?`, body: `To ${who} by ${to}. The rider can ask for this money again. This is final and cannot be undone.`, yes: 'Mark as failed', danger: true },
    done: status === 'PAID' ? 'Marked as paid.' : 'Marked as failed.',
  });
  const open = payoutOpen(r.status) && mayAct;

  return (
    <Screen title="Withdrawal" back load={load}
      footer={open && <View style={{ gap: space.sm }}>
        <Button title={isUtr(reference) ? `Mark ${rupees(r.amount)} as paid` : 'Enter the UTR to mark as paid'} kind="success" icon="checkmark" busy={busy === 'PAID'} disabled={!!busy || !isUtr(reference)} onPress={() => void settle('PAID')} />
        <Button title="Mark as failed" kind="outline" busy={busy === 'FAILED'} disabled={!!busy} onPress={() => void settle('FAILED')} />
      </View>}>
      {notice}
      <Card>
        <Txt v="display" num>{rupees(r.amount)}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Badge text={PAYOUT[r.status]?.[0] ?? r.status} tone={PAYOUT[r.status]?.[1]} />
          {r.late && <Badge text="Older than 3 working days" tone="danger" icon="alarm" />}
        </View>
        <Line label="Rider" value={r.rider.name ?? '—'} raw />
        <Line label="Phone" value={r.rider.phone ?? '—'} raw />
        <Line label="Method" value={r.method} raw />
        <Line label="UPI ID" value={r.upiId ?? '—'} raw />
        <Line label="Asked" value={dayClock(r.requestedAt)} />
        {r.processedAt && <Line label="Settled" value={dayClock(r.processedAt)} />}
        {!open && r.reference ? <Line label="UTR" value={r.reference} raw /> : null}
        {!open && r.note ? <Txt translate="no">{r.note}</Txt> : null}
        {r.upiId && <Button small kind="soft" icon="copy" title="Copy the UPI ID" onPress={() => void Clipboard.setStringAsync(r.upiId!).then(() => toast('Copied'))} />}
      </Card>
      {open && (
        <>
          <Txt color="muted">This does not send money. Pay the rider from your bank or UPI app first, then enter the UTR here.</Txt>
          <Field label="Bank UTR" value={utr ?? r.reference ?? ''} onChangeText={setUtr} autoCapitalize="characters" autoCorrect={false} maxLength={22} hint="The 12 to 22 letters and digits your bank or UPI app shows for this transfer." error={reference && !isUtr(reference) ? 'Enter 12 to 22 letters and digits.' : null} />
          <Field label="Note (optional)" value={note ?? r.note ?? ''} onChangeText={setNote} maxLength={500} multiline />
        </>
      )}
    </Screen>
  );
}
