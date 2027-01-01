'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import type { PickedAddress } from '@/components/address-picker';

// Leaflet touches `window` at import time, so it never renders on the server.
const AddressPicker = dynamic(() => import('@/components/address-picker').then((m) => m.AddressPicker), {
  ssr: false,
  loading: () => <div className="grid h-[480px] w-full place-items-center rounded-xl border bg-muted/40 text-sm text-muted-foreground">Loading map…</div>
});

export function NewAddressForm({ next }: { next: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<PickedAddress | null>(null);
  const [isDefault, setIsDefault] = useState(true);

  async function save() {
    if (!picked) return;
    if (!picked.line1.trim() || !picked.city.trim() || !picked.postalCode.trim()) {
      return toast.error('Address line 1, city and PIN code are required');
    }
    if (picked.latitude == null || picked.longitude == null) return toast.error('Tap the map to show where this address is');
    setBusy(true);
    try {
      const r = await fetch('/api/customer/addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...picked, isDefault })
      });
      if (!r.ok) {
        const data = (await r.json().catch(() => null)) as { message?: string } | null;
        return toast.error(data?.message || 'Failed to save');
      }
      toast.success('Address saved');
      router.push(next);
    } catch {
      toast.error('Failed to save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <AddressPicker landmark onChange={setPicked} />
      <label className="flex items-center justify-between rounded-lg border p-3">
        <span className="text-sm">Set as default</span>
        <Switch checked={isDefault} onCheckedChange={(v) => setIsDefault(!!v)} />
      </label>
      <Button onClick={() => void save()} disabled={busy || !picked} className="w-full">{busy ? 'Saving…' : 'Save address'}</Button>
    </div>
  );
}
