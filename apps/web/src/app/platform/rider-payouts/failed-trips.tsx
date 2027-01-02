'use client';
/** Trips that failed after pickup: staff say whether the rider is paid. */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { money } from '@/lib/utils';

export interface FailedTrip {
  id: string;
  code: string;
  rider: string;
  amount: number;
  why: string;
}

export function FailedTrips({ trips }: { trips: FailedTrip[] }) {
  if (trips.length === 0) return null;
  return (
    <Card>
      <CardContent className="p-4">
        <h2 className="font-semibold">Failed deliveries: pay the rider?</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The rider had the food, but the delivery failed. If it was not the rider&apos;s fault, for example the customer could not be reached, the address was wrong or the order was refused, pay the full amount. The rider gets a message either way.
        </p>
        <ul className="mt-3 divide-y">
          {trips.map((t) => <Trip key={t.id} trip={t} />)}
        </ul>
      </CardContent>
    </Card>
  );
}

function Trip({ trip }: { trip: FailedTrip }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function decide(pay: boolean) {
    if (!window.confirm(pay ? `Pay ${trip.rider} ${money(trip.amount, { decimal: true })} for this trip? This cannot be undone.` : `Record this as the fault of ${trip.rider} and pay nothing? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/platform/failed-trips/${trip.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pay, reason: reason.trim() || undefined }),
      });
      const j = (await r.json().catch(() => null)) as { error?: string; riderTold?: boolean } | null;
      if (!r.ok) return void toast.error(j?.error ?? 'We could not save this. Refresh the page and check.');
      toast.success(pay ? 'Added to the rider’s earnings.' : 'Recorded. The rider is not paid.');
      if (j?.riderTold === false) toast.warning('The message to the rider could not be sent. Please call the rider.');
    } catch {
      toast.error('The connection dropped. Refresh the page and check before you try again.');
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  return (
    <li className="flex flex-col gap-3 py-3 text-sm lg:flex-row lg:items-center">
      <div className="min-w-0 flex-1">
        <div className="font-medium">{trip.rider} · <span className="font-mono text-xs">{trip.code}</span> · {money(trip.amount, { decimal: true })}</div>
        <div className="text-xs text-muted-foreground">{trip.why}</div>
      </div>
      <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} aria-label="Reason, if it was the rider's fault" placeholder="Reason, if it was the rider's fault" className="h-11 lg:w-72" />
      <div className="flex flex-wrap gap-2">
        <Button variant="success" disabled={busy} onClick={() => decide(true)}>Pay full amount</Button>
        <Button variant="outline" disabled={busy || reason.trim().length < 3} onClick={() => decide(false)}>Rider&apos;s fault</Button>
      </div>
    </li>
  );
}
