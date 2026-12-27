'use client';
import { useState } from 'react';
import { CreditCard, Loader2, Undo2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/razorpay/parts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { money } from '@/lib/utils';

const REFUNDABLE = ['DELIVERED', 'DELIVERY_FAILED', 'CANCELLED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN', 'REFUND_PENDING', 'REFUND_INITIATED'];
type Destination = 'WALLET' | 'ORIGINAL_PAYMENT';

interface RefundableOrder {
  id: string;
  status: string;
  total: number | string;
  payments?: { id?: string; status: string; providerName: string | null; credentialOwnerId?: string | null; extraCapturedAt?: string | null }[];
  refunds?: { amount: number | string; status: string; paymentId?: string | null }[];
}

const rupees = (n: number) => money(n, { decimal: true });

/** Whose account holds the money: the restaurant's own, Flavrly's, or not recorded. */
export function collectedBy(order: Pick<RefundableOrder, 'payments'>): 'RESTAURANT' | 'FLAVRLY' | 'UNKNOWN' | null {
  const paid = order.payments?.find((p) => p.status === 'CAPTURED' && !p.extraCapturedAt);
  if (!paid) return null;
  if (paid.providerName === 'youpi') return 'RESTAURANT';
  if (!paid.credentialOwnerId) return 'UNKNOWN';
  return paid.credentialOwnerId === 'platform' ? 'FLAVRLY' : 'RESTAURANT';
}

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
  const remaining = Math.max(0, Math.round((Number(order.total) - alreadyRefunded) * 100) / 100);
  const holder = collectedBy(order);
  const manual = !!order.payments?.some((p) => p.status === 'CAPTURED' && p.providerName === 'youpi');

  const [amount, setAmount] = useState<number>(remaining);
  const [destination, setDestination] = useState<Destination>(holder === 'RESTAURANT' ? 'ORIGINAL_PAYMENT' : 'WALLET');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ status: string; text: string } | null>(null);

  async function submit() {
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
      if (j.status !== 'FAILED') setAmount(Math.max(0, Math.round((remaining - amount) * 100) / 100));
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
        <p>{waiting ? 'The full amount has been requested. It is complete once every refund above is confirmed.' : 'Fully refunded. Nothing left to refund.'}</p>
      </div>
    );
  }
  if (!REFUNDABLE.includes(order.status)) {
    return <div className="space-y-3 p-4 text-sm text-muted-foreground">{outcome}<p>This order cannot be refunded at its current stage.</p></div>;
  }

  const options: { id: Destination; icon: typeof Wallet; title: string; hint: string; disabled?: boolean }[] = [
    { id: 'ORIGINAL_PAYMENT', icon: CreditCard, title: 'Original payment', hint: holder ? 'Back to how the customer paid' : 'No online payment to return', disabled: !holder },
    { id: 'WALLET', icon: Wallet, title: 'Customer wallet', hint: 'Instant Flavrly credit' },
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
      {holder === 'UNKNOWN' && (
        <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
          We have no record of whose account collected this payment. Check that first. If the restaurant collected it, a wallet refund makes Flavrly owe the money.
        </p>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm font-medium">Amount (₹)
          <Input type="number" inputMode="decimal" min={0.01} max={remaining} step={0.01} value={amount || ''} onChange={(e) => setAmount(Number(e.target.value) || 0)} className="mt-1 h-11" />
        </label>
        <label className="text-sm font-medium">Reason (saved in the log)
          <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className="mt-1 h-11" />
        </label>
      </div>
      <Button disabled={busy} onClick={submit} className="h-11 w-full">
        {busy ? <Loader2 className="animate-spin" /> : <Undo2 />}
        Refund {rupees(amount || 0)} {destination === 'WALLET' ? 'to wallet' : 'to original payment'}
      </Button>
    </div>
  );
}

export function resultText(status: string, destination: Destination, amount: string, note?: string): string {
  if (note) return note;
  if (status === 'COMPLETED') return destination === 'WALLET' ? `${amount} is in the customer's wallet.` : `${amount} was returned to the original payment method.`;
  if (status === 'FAILED') return `The gateway refused this refund of ${amount}. No money was returned.`;
  return `${amount} was sent to the payment gateway. It is not final yet. This page shows Refunded once the gateway confirms.`;
}
