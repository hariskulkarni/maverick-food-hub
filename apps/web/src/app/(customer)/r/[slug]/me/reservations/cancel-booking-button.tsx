'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { reportApiError } from '@/lib/api-error';

export function CancelBookingButton({ slug, id, code, depositPaid }: { slug: string; id: string; code: string; depositPaid: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function cancel() {
    const ok = depositPaid
      ? window.confirm(`Cancel booking ${code}? Ask the restaurant to return the deposit you paid.`)
      : window.confirm(`Cancel booking ${code}?`);
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/r/${slug}/reservations/${id}/cancel`, { method: 'POST' });
      if (!res.ok) { await reportApiError(res, 'Could not cancel the booking'); return; }
      toast.success('Booking cancelled');
      router.refresh();
    } catch {
      toast.error('Could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return <Button size="sm" variant="outline" className="text-destructive" onClick={cancel} disabled={busy}>Cancel booking</Button>;
}
