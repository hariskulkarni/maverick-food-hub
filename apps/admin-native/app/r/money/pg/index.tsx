import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSend, useSure } from '@/components/money/parts';
import { usePg } from '@/components/money/pg';
import { Fact } from '@/components/riders/parts';
import { Badge, Button, Card, Row, Screen, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { rupees, words, type PgHeld } from '@/lib/money';
import { space } from '@/lib/theme';

const FEATURE: Record<string, string> = { REQUESTED: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Rejected', DISABLED: 'Turned off by Flavrly' };

export default function PgHome() {
  const router = useRouter();
  const load = usePg();
  const d = load.data;
  const sure = useSure();
  const { busy, send } = useSend(load.reload);

  async function decide(h: PgHeld, decision: 'CONFIRM' | 'DECLINE') {
    const code = h.orderCode ?? '—';
    const title = decision === 'CONFIRM' ? `Confirm order ${code}, ${rupees(h.amountPaise)}?` : `Decline order ${code}, ${rupees(h.amountPaise)}?`;
    const note = await sure('Confirm a decision about a paid order', decision === 'CONFIRM'
      ? { title, body: h.reason === 'late_payment_accepted' ? 'The order goes to your kitchen now as a new order. Accept it on the orders board as usual. The late payment is booked as the payment of this order.' : 'The order goes to your kitchen now as a new order. Accept it on the orders board as usual.', yes: 'Confirm and send to kitchen' }
      : { title, body: 'The order is cancelled and will not be prepared. The money of the customer is in your bank account, so a refund must be sent from it. Flavrly starts the refund and a second person approves it.', yes: 'Decline and cancel', danger: true, reason: { label: 'Reason (shown to Flavrly)' } });
    if (note === null) return;
    await send(h.exceptionId, `/api/admin/pg/held-orders/${h.exceptionId}`, { json: { decision, note: note.trim() || undefined } }, decision === 'CONFIRM' ? 'Order confirmed and sent to the kitchen.' : 'Order declined. The customer will be refunded.');
  }

  return (
    <Screen title="Flavrly PG payments" back load={load}>
      {d && (
        <>
          <Txt color="muted">Direct UPI payments into your bank account. An order reaches your kitchen only after the credit is matched on your bank statement.</Txt>
          {d.heldOrders.length > 0 && (
            <Card tone="warning">
              <Txt v="heading">Paid orders waiting for your confirmation</Txt>
              <Txt v="small">The payment is on your bank statement, but the order is old or the payment came late, so it did not go to the kitchen. Confirm only if you can still prepare it now. If you decline, the order is cancelled and the customer must be refunded.</Txt>
            </Card>
          )}
          {d.heldOrders.map((h) => (
            <Card key={h.exceptionId}>
              <View style={{ flexDirection: 'row', gap: space.sm }}><Txt v="heading" translate="no" style={{ flex: 1 }}>{h.orderCode ?? '—'}</Txt><Txt v="heading" num>{rupees(h.amountPaise)}</Txt></View>
              <Badge tone="warning" text={h.reason === 'late_payment_accepted' ? 'Late payment accepted by Flavrly' : 'Paid long after ordering'} />
              <Txt v="small" color="muted">{`Waiting since ${dayClock(h.createdAt)}`}</Txt>
              <Button title="Confirm" icon="checkmark" busy={busy === h.exceptionId} disabled={!!busy} onPress={() => void decide(h, 'CONFIRM')} />
              <Button kind="outline" title="Decline" icon="close" disabled={!!busy} onPress={() => void decide(h, 'DECLINE')} />
            </Card>
          ))}
          <Card>
            <Row icon="card-outline" title="Payments" sub={d.counts.review > 0 ? `${d.counts.review} need a review` : 'Search by order, UTR or amount'} onPress={() => router.push('/r/money/pg/payments')} />
            <Row icon="return-down-back-outline" title="Refunds to send" sub={d.refunds.length ? `${d.refunds.length} waiting` : 'No pending refunds.'} tone={d.refunds.length ? 'warning' : 'neutral'} onPress={() => router.push('/r/money/pg/refunds')} />
            <Row icon="help-circle-outline" title="Bank credits without a payment" sub={`${d.unmatchedCredits.length} credits, ${d.exceptions.length} open exceptions`} onPress={() => router.push('/r/money/pg/credits')} />
            <Row icon="cloud-upload-outline" title="Upload a bank statement" sub="CSV file from net banking" onPress={() => router.push('/r/money/pg/statement')} />
            <Row icon="download-outline" title="Export reconciliation" sub="CSV or Excel" onPress={() => router.push('/r/money/pg/export')} />
            <Row icon="at-outline" title="Receiving UPI ID" sub={d.feature ? FEATURE[d.feature] ?? words(d.feature) : 'Not requested yet'} onPress={() => router.push('/r/money/pg/upi')} />
          </Card>
          <Card>
            <Txt v="heading">Receiving account</Txt>
            {d.accounts.length === 0 && <Txt color="muted">Flavrly has not registered a receiving account yet.</Txt>}
            {d.accounts.map((a) => (
              <View key={a.id} style={{ gap: space.xs, paddingVertical: space.sm }}>
                <Txt v="strong" translate="no" selectable>{a.vpa}</Txt>
                <Txt v="small" color="muted" translate="no">{`${a.legalEntityName} · ${a.ifsc ?? '—'} · ••••${a.accountLast4 ?? '—'}`}</Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Badge text={words(a.status)} tone={a.status === 'VERIFIED' ? 'success' : a.status === 'REVOKED' ? 'danger' : 'warning'} />
                  {a.paused && <Badge text="New payments paused" tone="warning" icon="pause" />}
                </View>
              </View>
            ))}
            {d.accounts.length > 0 && !d.accounts.some((a) => a.status === 'VERIFIED') && <Txt v="small" color="muted">New Flavrly PG checkouts stay off until Flavrly verifies an account.</Txt>}
          </Card>
          <Card tone={d.health.releaseDead ? 'danger' : d.health.staleObserved ? 'warning' : undefined}>
            <Txt v="heading">Health</Txt>
            <Fact label="Last message of the gateway">{d.health.lastWebhookAt ? dayClock(d.health.lastWebhookAt) : '—'}</Fact>
            <Fact label="Paid, no bank credit after 30 min">{String(d.health.staleObserved)}</Fact>
            <Fact label="Orders waiting for the kitchen">{String(d.health.releasePending)}</Fact>
            <Fact label="Orders that did not reach the kitchen">{String(d.health.releaseDead)}</Fact>
            {d.health.staleObserved > 0 && <Txt v="small">Upload the bank statement of today, so these payments can be matched and the orders released.</Txt>}
          </Card>
        </>
      )}
    </Screen>
  );
}
