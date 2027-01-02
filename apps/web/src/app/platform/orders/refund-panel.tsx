'use client';
import { useState } from 'react';
import { CreditCard, Loader2, Undo2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { BusyButton, StatusBadge } from '@/components/razorpay/parts';
import { Input } from '@/components/ui/input';
import { paidTwice } from '@/lib/checkout-helpers';
import { money } from '@/lib/utils';

const REFUNDABLE = ['DELIVERED', 'DELIVERY_FAILED', 'CANCELLED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN', 'REFUND_PENDING', 'REFUND_INITIATED'];
type Destination = 'WALLET' | 'ORIGINAL_PAYMENT';

interface RefundableOrder {
  id: string;
  status: string;
  total: number | string;
  walletApplied?: number | string;
  paymentMethod: string;
  codCollection?: { status: string; amountCollected: number | string | null; notes?: string | null } | null;
  payments?: { id?: string; status: string; amount?: number | string; providerName: string | null; credentialOwnerId?: string | null; extraCapturedAt?: string | null; gatewayPaymentId?: string | null; providerRef?: string | null }[];
  refunds?: { amount: number | string; status: string; paymentId?: string | null }[];
}

const rupees = (n: number) => money(n, { decimal: true });

type Holder = 'RESTAURANT' | 'FLAVRLY' | 'UNKNOWN' | 'CASH' | 'WALLET' | 'NO_GATEWAY' | 'UNPAID';

/** Who holds the money the customer paid. UNKNOWN is only for gateway payments: cash and wallet never had an account. */
export function collectedBy(order: Pick<RefundableOrder, 'payments' | 'paymentMethod'>): Holder {
  const paid = order.payments?.find((p) => p.status === 'CAPTURED' && !p.extraCapturedAt);
  if (!paid) return order.paymentMethod === 'COD' ? 'CASH' : 'UNPAID';
  switch (paid.providerName) {
    case 'youpi': return 'RESTAURANT';
    case 'cod': return 'CASH';
    case 'wallet': return 'WALLET';
    case 'razorpay':
    case 'phonepe':
      return !paid.credentialOwnerId ? 'UNKNOWN' : paid.credentialOwnerId === 'platform' ? 'FLAVRLY' : 'RESTAURANT';
    default: return 'NO_GATEWAY';
  }
}

/** The destinations refundOrder() accepts for this order. */
export function destinations(order: Pick<RefundableOrder, 'payments'>): Destination[] {
  const paid = order.payments?.find((p) => p.status === 'CAPTURED' && !p.extraCapturedAt);
  // Direct UPI: the restaurant's bank has the money, and wallet credit is refused.
  if (paid ? paid.providerName === 'youpi' : order.payments?.some((p) => p.providerName === 'youpi')) return ['ORIGINAL_PAYMENT'];
  const reversible =
    paid?.providerName === 'razorpay' ? !!paid.gatewayPaymentId || !!paid.providerRef?.startsWith('pay_')
    : paid?.providerName === 'phonepe' ? !!paid.providerRef
    : !!paid && (!paid.providerName || paid.providerName === 'mock');
  return reversible ? ['ORIGINAL_PAYMENT', 'WALLET'] : ['WALLET'];
}

const HOLDER_NOTE: Partial<Record<Holder, string>> = {
  UNKNOWN: 'We have no record of whose account collected this payment. Check that first. If the restaurant collected it, a wallet refund makes Flavrly owe the money.',
  CASH: 'This is a cash order, so no online payment can be returned. The refund goes to the wallet. Check that the cash was really paid.',
  WALLET: 'The customer paid from their Flavrly wallet, so the refund goes back there.',
  NO_GATEWAY: 'No payment gateway is recorded for this payment. A refund to the original payment is only written down here, and no money moves.',
  UNPAID: 'No completed payment is recorded for this order. Check that the customer really paid before you refund.',
};

/** A gateway refund is not finished until the gateway confirms it; Flavrly PG refunds are sent by hand. */
export function RefundStatus({ status, manual }: { status: string; manual: boolean }) {
  if (status === 'COMPLETED') return <StatusBadge tone="success">Refunded</StatusBadge>;
  if (status === 'FAILED') return <StatusBadge tone="destructive">Failed, no money returned</StatusBadge>;
  return <StatusBadge tone="warning">{manual ? 'Waiting for the bank refund' : 'Sent, waiting for confirmation'}</StatusBadge>;
}

export function RefundPanel({ order, onDone }: { order: RefundableOrder; onDone: () => void }) {
  // As on the server: failed refunds moved no money, and refunds of an extra payment are not this order's money.
  const extra = new Set((order.payments ?? []).filter((p) => p.extraCapturedAt).map((p) => p.id));
  const live = (order.refunds ?? []).filter((r) => r.status !== 'FAILED' && !(r.paymentId && extra.has(r.paymentId)));
  const alreadyRefunded = live.reduce((s, r) => s + Number(r.amount), 0);
  const waiting = live.some((r) => r.status === 'PENDING');
  const holder = collectedBy(order);
  // A wallet order has a total of 0. Its money is still out only while the order was never cancelled: cancelling gives it back.
  const paid = holder === 'WALLET' && ['DELIVERED', 'DELIVERY_FAILED'].includes(order.status) ? Number(order.walletApplied ?? 0) : Number(order.total);
  // Cash and online both kept: both can go back, and the one paid too much is suggested first.
  const twice = paidTwice({ ...order, payments: (order.payments ?? []).map((p) => ({ ...p, amount: p.amount ?? 0 })) });
  const remaining = Math.max(0, Math.round((paid + twice - alreadyRefunded) * 100) / 100);
  const extraLeft = Math.round((twice - alreadyRefunded) * 100) / 100;
  const manual = !!order.payments?.some((p) => p.status === 'CAPTURED' && p.providerName === 'youpi');

  const [amount, setAmount] = useState<number>(extraLeft > 0 ? extraLeft : remaining);
  const accepted = destinations(order);
  // The original payment method is what /refunds promises. The wallet is preselected only for cash and wallet orders.
  const [destination, setDestination] = useState<Destination | null>(() => {
    if (accepted.includes('ORIGINAL_PAYMENT')) return 'ORIGINAL_PAYMENT';
    return holder === 'CASH' || holder === 'WALLET' ? 'WALLET' : null;
  });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ status: string; text: string } | null>(null);

  async function submit() {
    if (!destination) return;
    if (!(amount > 0) || amount > remaining) {
      toast.error(`Enter an amount up to ${rupees(remaining)}.`);
      return;
    }
    const ok = window.confirm(
      `Refund ${rupees(amount)} to ${destination === 'WALLET' ? "the customer's wallet" : 'the original payment method'}? This cannot be undone.`
    );
    if (!ok) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch(`/api/platform/orders/${order.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, destination, reason: reason || undefined })
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) {
        // A 5xx can arrive after the refund was created, so do not say that nothing happened.
        setResult({ status: 'ERROR', text: j.message || 'We could not confirm this refund. Check the refund list above before you try again.' });
        onDone();
        return;
      }
      setResult({ status: j.status, text: resultText(j.status, destination, rupees(amount), j.note) });
      if (j.status !== 'FAILED') setAmount(twice ? 0 : Math.max(0, Math.round((remaining - amount) * 100) / 100)); // never offer the second payment by itself
      setReason('');
      onDone();
    } catch {
      setResult({ status: 'ERROR', text: 'The connection dropped. The refund may have gone through. Check the refund list above before you try again.' });
      onDone();
    } finally {
      setBusy(false);
    }
  }

  const outcome = result && (
    <div role={result.status === 'ERROR' || result.status === 'FAILED' ? 'alert' : 'status'} className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
      {result.status !== 'ERROR' && <RefundStatus status={result.status} manual={manual} />}
      <p>{result.text}</p>
    </div>
  );

  if (remaining <= 0) {
    return (
      <div className="space-y-3 p-4 text-sm text-muted-foreground">
        {outcome}
        <p>{holder === 'WALLET' && order.status.startsWith('CANCELLED') ? 'The customer paid from their Flavrly wallet. Cancelling the order puts that money back by itself, so there is nothing to refund here.' : waiting ? 'The full amount has been requested. It is complete once every refund above is confirmed.' : 'Fully refunded. Nothing left to refund.'}</p>
      </div>
    );
  }
  if (!REFUNDABLE.includes(order.status)) {
    return <div className="space-y-3 p-4 text-sm text-muted-foreground">{outcome}<p>This order cannot be refunded at its current stage.</p></div>;
  }

  const options: { id: Destination; icon: typeof Wallet; title: string; hint: string; disabled?: boolean }[] = [
    { id: 'ORIGINAL_PAYMENT', icon: CreditCard, title: 'Original payment', hint: accepted.includes('ORIGINAL_PAYMENT') ? 'Back to how the customer paid' : 'No online payment to return', disabled: !accepted.includes('ORIGINAL_PAYMENT') },
    { id: 'WALLET', icon: Wallet, title: 'Customer wallet', hint: accepted.includes('WALLET') ? accepted.includes('ORIGINAL_PAYMENT') ? 'Only if the customer asked for it' : 'Instant Flavrly credit' : 'Not possible for direct UPI', disabled: !accepted.includes('WALLET') },
  ];

  return (
    <div className="space-y-3 p-4">
      {outcome}
      <p className="text-sm text-muted-foreground">
        Refundable balance: <strong className="text-foreground">{rupees(remaining)}</strong>
        {alreadyRefunded > 0 && <> · already refunded or on the way {rupees(alreadyRefunded)}</>}
      </p>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Send the money to</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {options.map((o) => (
            <label key={o.id} className={`flex min-h-11 items-center gap-2 rounded-lg border p-2.5 text-sm focus-within:ring-2 focus-within:ring-ring ${o.disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${destination === o.id ? 'border-primary bg-primary/5' : ''}`}>
              <input type="radio" name={`refund-to-${order.id}`} className="size-4 accent-primary" checked={destination === o.id} disabled={o.disabled} onChange={() => setDestination(o.id)} />
              <o.icon className="size-4 shrink-0 text-primary" aria-hidden />
              <span><span className="block font-medium">{o.title}</span><span className="block text-xs text-muted-foreground">{o.hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      {holder === 'RESTAURANT' && (
        <p className={`rounded-lg border p-3 text-sm ${destination === 'WALLET' ? 'border-warning/50 bg-warning/10' : 'bg-muted/30'}`}>
          {destination === 'WALLET'
            ? 'The restaurant collected this money in its own account. If you refund to the wallet, Flavrly owes the customer this amount and must recover it from the restaurant.'
            : 'The restaurant collected this money in its own account, so the refund comes from there.'}
        </p>
      )}
      {HOLDER_NOTE[holder] && (
        <p className={`rounded-lg border p-3 text-sm ${holder === 'CASH' || holder === 'WALLET' ? 'bg-muted/30' : 'border-warning/50 bg-warning/10'}`}>{HOLDER_NOTE[holder]}</p>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm font-medium">Amount (₹)
          <Input type="number" inputMode="decimal" min={0.01} max={remaining} step={0.01} value={amount || ''} onChange={(e) => setAmount(Number(e.target.value) || 0)} className="mt-1 h-11" />
        </label>
        <label className="text-sm font-medium">Reason (saved in the log)
          <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className="mt-1 h-11" />
        </label>
      </div>
      <BusyButton busy={busy} disabled={!destination || !(amount > 0)} onClick={submit} className="w-full">
        {busy ? <Loader2 className="animate-spin" /> : <Undo2 />}
        {destination && !(amount > 0) ? 'Enter an amount' : destination ? <>Refund {rupees(amount)} {destination === 'WALLET' ? 'to wallet' : 'to original payment'}</> : 'Choose where to send the money'}
      </BusyButton>
    </div>
  );
}

export function resultText(status: string, destination: Destination, amount: string, note?: string): string {
  if (note) return note;
  if (status === 'COMPLETED') return destination === 'WALLET' ? `${amount} is in the customer's wallet.` : `${amount} was returned to the original payment method.`;
  if (status === 'FAILED') return `The gateway refused this refund of ${amount}. No money was returned.`;
  return `${amount} was sent to the payment gateway. It is not final yet. This page shows Refunded once the gateway confirms.`;
}
