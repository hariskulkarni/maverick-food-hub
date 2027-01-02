import { useState } from 'react';
import { Note, Tick } from '@/components/menu/parts';
import { useSend, useSure } from '@/components/money/parts';
import { Fact } from '@/components/riders/parts';
import { Button, Card, Field, Screen, Txt } from '@/components/ui';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/use-load';

interface Upi { status: 'NONE' | 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'DISABLED'; receivingVpa: string; pendingVpa: string }

export default function UpiId() {
  const load = useLoad<Upi>('/api/app/admin/money/upi');
  const d = load.data;
  const sure = useSure();
  const { me } = useSession();
  const name = me?.restaurants.find((x) => x.id === me.activeRestaurantId)?.name ?? '';
  const { busy, send } = useSend(load.reload);
  const [read, setRead] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const vpa = (typed ?? (d?.pendingVpa || d?.receivingVpa) ?? '').trim();

  async function change() {
    if ((await sure('Confirm a new receiving UPI ID', { title: `Ask for payments to ${vpa}?`, body: `This is for ${name}. It takes effect only after Flavrly has verified the bank account.`, yes: 'Request change' })) === null) return;
    if (await send('vpa', '/api/admin/youpi/vpa', { json: { receivingVpa: vpa } }, 'Request sent for verification')) setTyped(null);
  }
  return (
    <Screen title="Flavrly PG UPI" sub="Experimental" back load={load}>
      <Card tone="warning">
        <Txt v="heading">Caution</Txt>
        <Txt>Flavrly PG is an experimental, self-hosted research gateway. It is NOT bank/NPCI-certified, audited, or production-grade.</Txt>
        <Txt>Payment confirmation is observer-based (bank SMS/email parsing) and is NOT a guarantee of settlement.</Txt>
        <Txt>Pilot / low-value use only; a per-day transaction cap applies.</Txt>
        <Txt>By requesting this, you accept the experimental risk for these transactions.</Txt>
      </Card>
      {d?.status === 'NONE' && (
        <Card>
          <Tick title="I have read the caution above and accept the experimental risk." on={read} onPress={() => setRead(!read)} />
          <Button title="Request this feature" busy={busy === 'ask'} disabled={!read || !!busy} onPress={() => void send('ask', '/api/admin/youpi/request', { json: {} }, 'Request sent')} />
        </Card>
      )}
      {d?.status === 'REQUESTED' && <Note tone="info">Waiting for approval by Flavrly.</Note>}
      {d?.status === 'REJECTED' && <Note tone="danger">Your request was rejected. Contact Flavrly; they can reset it so you can request again.</Note>}
      {d?.status === 'DISABLED' && <Note>Turned off by Flavrly.</Note>}
      {d?.status === 'APPROVED' && (
        <Card>
          <Fact label="Active receiving UPI ID" raw={!!d.receivingVpa}>{d.receivingVpa || 'Not set'}</Fact>
          {d.pendingVpa !== '' && <><Fact label="Change requested to" raw>{d.pendingVpa}</Fact><Txt v="small" color="muted">It takes effect only after Flavrly has verified the bank account.</Txt></>}
          <Field label="Request a new receiving UPI ID" value={typed ?? (d.pendingVpa || d.receivingVpa)} onChangeText={setTyped} placeholder="name@bank" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
          <Button title="Request change" busy={busy === 'vpa'} disabled={!vpa || !!busy} onPress={() => void change()} />
          <Txt v="small" color="muted">Payments stay pending until the bank credit is confirmed on your statement. A per-day transaction cap applies.</Txt>
        </Card>
      )}
    </Screen>
  );
}
