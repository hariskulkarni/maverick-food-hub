'use client';
import { useState } from 'react';
import { DrawerSection } from '@/components/admin/detail-drawer';
import { BusyButton } from '@/components/razorpay/parts';
import { Input } from '@/components/ui/input';

const CLOSED = /^(DELIVERED|CANCELLED|REFUND)/;
/** Where the food is made and may have reached the customer (as ALLOWED_NEXT in server/orders.ts). */
const CAN_DELIVER = ['READY', 'OUT_FOR_DELIVERY', 'RIDER_REACHED_CUSTOMER', 'DELIVERY_OTP_FAILED', 'CUSTOMER_UNREACHABLE'];

/** Support ends a stuck order: cancel with a refund, or mark it delivered. */
export function ClosePanel({ order, onDone }: { order: { id: string; status: string }; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function close(action: 'CANCEL' | 'DELIVERED') {
    const ask = action === 'CANCEL' ? 'Cancel this order? If the customer has paid, they are refunded.' : 'Mark this order delivered? On a cash order the rider is recorded as holding the cash.';
    if (!window.confirm(`${ask} This cannot be undone.`)) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await fetch(`/api/platform/orders/${order.id}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason })
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; refund?: 'NONE' | 'STARTED' | 'REVIEW' };
      setResult(
        !r.ok ? { ok: false, text: j.error || 'We could not confirm this. Check the status above before you try again.' }
        : action === 'DELIVERED' ? { ok: true, text: 'Marked delivered.' }
        : { ok: true, text: j.refund === 'STARTED' ? 'Cancelled. The refund has started.' : j.refund === 'REVIEW' ? 'Cancelled. The refund was not sent by itself: send it below.' : 'Cancelled. No payment to refund.' }
      );
    } catch {
      setResult({ ok: false, text: 'The connection dropped. Check the status above before you try again.' });
    } finally {
      setBusy(false);
      onDone();
    }
  }

  if (CLOSED.test(order.status) && !result) return null;
  return (
    <DrawerSection title="Close this order">
      <div className="space-y-3 p-4 text-sm">
        {result && <p role={result.ok ? 'status' : 'alert'} className="rounded-lg border bg-muted/30 p-3">{result.text}</p>}
        {!CLOSED.test(order.status) && (
          <>
            <label className="block font-medium">Reason (the customer can see it)
              <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className="mt-1 h-11" />
            </label>
            <div className="flex flex-wrap gap-2">
              <BusyButton busy={busy} variant="outline" disabled={reason.trim().length < 3} onClick={() => close('CANCEL')}>Cancel order</BusyButton>
              {CAN_DELIVER.includes(order.status) && (
                <BusyButton busy={busy} variant="outline" disabled={reason.trim().length < 3} onClick={() => close('DELIVERED')}>Mark delivered</BusyButton>
              )}
            </div>
          </>
        )}
      </div>
    </DrawerSection>
  );
}
