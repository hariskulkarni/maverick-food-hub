'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Check, X } from 'lucide-react';
import { toast } from 'sonner';

export function PlatformRiderActions({ id, dateOfBirth }: { id: string; dateOfBirth: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [dob, setDob] = useState(dateOfBirth);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-xs text-muted-foreground">
        Date of birth
        <Input type="date" data-bug-mask value={dob} onChange={(e) => setDob(e.target.value)} className="mt-1 h-9 w-40" />
      </label>
      <Button size="sm" disabled={busy} onClick={async () => {
        setBusy(true);
        const r = await fetch(`/api/platform/rider-applications/${id}/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dateOfBirth: dob }) });
        setBusy(false);
        if (!r.ok) return toast.error('Failed: ' + (await r.text()));
        toast.success('Rider approved. Please call or WhatsApp the rider to tell them.');
        router.refresh();
      }}><Check className="size-4" /> Approve</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
        const reason = prompt('Reason?');
        if (reason === null) return; // Cancel
        setBusy(true);
        const r = await fetch(`/api/platform/rider-applications/${id}/reject`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason })
        });
        setBusy(false);
        if (!r.ok) return toast.error('Failed');
        toast.success('Rejected');
        router.refresh();
      }}><X className="size-4" /> Reject</Button>
    </div>
  );
}
