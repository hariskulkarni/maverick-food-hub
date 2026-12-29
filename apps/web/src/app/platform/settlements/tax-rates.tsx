'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { SettlementTaxes } from '@/lib/platform-fees';

/** TCS and TDS rates used by every settlement. */
export function TaxRates({ tcsPct, tdsPct }: SettlementTaxes) {
  const router = useRouter();
  const [tcs, setTcs] = useState(String(tcsPct));
  const [tds, setTds] = useState(String(tdsPct));
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/platform/settlements/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tcsPct: Number(tcs), tdsPct: Number(tds) }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Could not save the rates');
      toast.success('Tax rates saved');
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card><CardContent className="p-4">
      <form onSubmit={save} className="flex flex-wrap items-end gap-3">
        <div className="basis-full">
          <h2 className="font-semibold">Tax rates</h2>
          <p className="text-sm text-muted-foreground"><strong>Check rates with your CA.</strong> A change applies to every settlement you open from now on, including past periods.</p>
        </div>
        <div>
          <Label htmlFor="tcs-pct">GST TCS %</Label>
          <Input id="tcs-pct" type="number" min={0} max={10} step="any" required value={tcs} onChange={(e) => setTcs(e.target.value)} className="mt-1 w-28" />
        </div>
        <div>
          <Label htmlFor="tds-pct">Income-tax TDS %</Label>
          <Input id="tds-pct" type="number" min={0} max={10} step="any" required value={tds} onChange={(e) => setTds(e.target.value)} className="mt-1 w-28" />
        </div>
        <Button type="submit" size="sm" disabled={busy}>{busy ? 'Saving…' : 'Save rates'}</Button>
      </form>
    </CardContent></Card>
  );
}
