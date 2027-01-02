import { useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { confirmIdentity } from '@/components/platform/hooks';
import { readAmount, refundState, resultText, type Destination } from '@/components/platform/rules';
import { Badge, Button, Card, Field, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { exact } from '@/lib/orders';
import { changed, useLoad } from '@/lib/use-load';

interface Plan { code: string; restaurantName: string; remaining: number; suggested: number; alreadyRefunded: number; preselected: Destination | null; blocked: string | null; manual: boolean; destinations: { id: Destination; note: string | null }[] }

export default function Refund() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { ask, toast } = useFeedback();
  const load = useLoad<Plan>(`/api/app/admin/platform/orders/${id}/refund`);
  const d = load.data;
  const [to, setTo] = useState<Destination | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false); // two quick taps come before the next render
  const [result, setResult] = useState<{ status: string; text: string } | null>(null);

  const dest = to ?? d?.preselected ?? null;
  const typed = text ?? (d ? String(d.suggested) : '');
  const amount = d ? readAmount(typed, d.remaining) : null;
  const both = (d?.destinations.length ?? 0) > 1;

  const send = async () => {
    if (running.current) return;
    running.current = true;
    try { await refund(); } finally { running.current = false; }
  };
  const refund = async () => {
    if (!d || !dest || amount === null) return;
    const yes = await ask({ title: `Refund ${exact(amount)}?`, body: `Order ${d.code} of ${d.restaurantName}. It goes to ${dest === 'WALLET' ? "the customer's wallet" : 'the original payment method'}. This cannot be undone.`, yes: `Refund ${exact(amount)}`, danger: true });
    if (yes === null) return;
    const refused = await confirmIdentity('Confirm the refund');
    if (refused !== null) { if (refused) toast(refused, 'danger'); return; }
    setBusy(true);
    setResult(null);
    try {
      const r = await api<{ status: string; note?: string }>(`/api/platform/orders/${id}`, { json: { amount, destination: dest, reason: reason.trim() || undefined }, timeoutMs: 60_000 });
      setResult({ status: r.status, text: resultText(r.status, dest, exact(amount), r.note) });
      toast(r.status === 'FAILED' ? 'The refund failed.' : r.status === 'COMPLETED' ? 'Refunded.' : 'Refund sent.', r.status === 'FAILED' ? 'danger' : 'success');
      // As on the website: what is left is never filled in by itself.
      if (r.status !== 'FAILED') { setText(''); setReason(''); }
    } catch (e) {
      const x = e instanceof ApiError ? e : new ApiError(0, String(e));
      const unsure = x.status === 0 || x.status >= 500;
      setResult({ status: 'ERROR', text: unsure ? 'We could not confirm this refund. It may have gone through. Check the refunds of the order before you try again.' : x.message });
      toast(unsure ? 'We could not confirm this refund.' : x.message, 'danger');
      // After an unclear answer nothing is filled in, so a second press cannot repeat the refund.
      if (unsure) setText('');
    } finally {
      changed('orders', 'money');
      await load.reload();
      setBusy(false);
    }
  };

  return (
    <Screen title="Refund" back load={load}
      footer={d && !d.blocked && <Button kind="danger" icon="return-down-back" busy={busy} disabled={!dest || amount === null || !!load.error} onPress={send}
        title={!dest ? 'Choose where to send the money' : amount === null ? 'Enter an amount' : `Refund ${exact(amount)}`} />}>
      {result && (
        <Card tone={result.status === 'ERROR' || result.status === 'FAILED' ? 'danger' : 'success'}>
          {result.status !== 'ERROR' && <Badge text={refundState(result.status, !!d?.manual).label} tone={refundState(result.status, !!d?.manual).tone} />}
          <Txt accessibilityLiveRegion="polite">{result.text}</Txt>
        </Card>
      )}
      {d?.blocked && <Card><Txt>{d.blocked}</Txt></Card>}
      {d && !d.blocked && (
        <>
          <Card>
            <Txt color="muted">Can be refunded</Txt>
            <Txt v="title" num>{exact(d.remaining)}</Txt>
            {d.alreadyRefunded > 0 && <Txt v="small" color="muted">{`Already refunded or on the way: ${exact(d.alreadyRefunded)}`}</Txt>}
          </Card>
          <Card>
            <Txt v="heading" accessibilityRole="header">Send the money to</Txt>
            {d.destinations.map((x) => (
              <Row key={x.id} icon={x.id === 'WALLET' ? 'wallet' : 'card'} tone={dest === x.id ? 'primary' : 'neutral'} title={x.id === 'WALLET' ? 'Customer wallet' : 'Original payment'}
                sub={x.id === 'ORIGINAL_PAYMENT' ? 'Back to how the customer paid' : both ? 'Only if the customer asked for it' : 'Instant Flavrly credit'}
                right={dest === x.id ? <Badge text="Chosen" tone="primary" icon="checkmark" /> : undefined} onPress={dest === x.id ? undefined : () => setTo(x.id)} />
            ))}
            {d.destinations.find((x) => x.id === dest)?.note ? <Card tone="warning"><Txt>{d.destinations.find((x) => x.id === dest)!.note}</Txt></Card> : null}
          </Card>
          <Field label="Amount in rupees" value={typed} onChangeText={setText} keyboardType="decimal-pad" error={typed && amount === null ? `Enter an amount up to ${exact(d.remaining)}.` : null} />
          <Field label="Reason (saved in the log)" value={reason} onChangeText={setReason} maxLength={300} multiline />
        </>
      )}
    </Screen>
  );
}
