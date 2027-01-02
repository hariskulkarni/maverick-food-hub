'use client';
import { useState } from 'react';
import { CreditCard, Loader2, Undo2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { BusyButton, StatusBadge } from '@/components/razorpay/parts';
import { Input } from '@/components/ui/input';
import { holderNote, refundPlan, resultText, type Destination, type RefundableOrder } from '@/lib/refund-options';
import { money } from '@/lib/utils';

const rupees = (n: number) => money(n, { decimal: true });

/** A gateway refund is not finished until the gateway confirms it; Flavrly PG refunds are sent by hand. */
export function RefundStatus({ status, manual }: { status: string; manual: boolean }) {
  if (status === 'COMPLETED') return <StatusBadge tone="success">Refunded</StatusBadge>;
  if (status === 'FAILED') return <StatusBadge tone="destructive">Failed, no money returned</StatusBadge>;
  return <StatusBadge tone="warning">{manual ? 'Waiting for the bank refund' : 'Sent, waiting for confirmation'}</StatusBadge>;
}

export function RefundPanel({ order, onDone }: { order: RefundableOrder; onDone: () => void }) {
  const { holder, twice, remaining, alreadyRefunded, manual, accepted, suggested, preselected, blocked } = refundPlan(order);

  const [amount, setAmount] = useState<number>(suggested);
  const [destination, setDestination] = useState<Destination | null>(preselected);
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

  if (blocked) return <div className="space-y-3 p-4 text-sm text-muted-foreground">{outcome}<p>{blocked}</p></div>;

  const note = holderNote(holder, destination);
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

      {note && (
        <p className={`rounded-lg border p-3 text-sm ${holder === 'CASH' || holder === 'WALLET' || (holder === 'RESTAURANT' && destination !== 'WALLET') ? 'bg-muted/30' : 'border-warning/50 bg-warning/10'}`}>{note}</p>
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
