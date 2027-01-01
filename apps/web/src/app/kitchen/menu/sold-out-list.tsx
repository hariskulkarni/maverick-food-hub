'use client';
import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { reportApiError } from '@/lib/api-error';

interface Item { id: string; name: string; isAvailable: boolean; group: string }

export function SoldOutList({ items: initial }: { items: Item[] }) {
  const [items, setItems] = useState(initial);
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  async function toggle(item: Item, isAvailable: boolean) {
    setBusyId(item.id);
    const r = await fetch(`/api/kitchen/menu/${item.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isAvailable }),
    }).catch(() => null);
    setBusyId(null);
    if (!r) return toast.error('Network problem. Not changed.');
    if (!r.ok) return reportApiError(r, 'Not changed');
    setItems((all) => all.map((i) => (i.id === item.id ? { ...i, isAvailable } : i)));
    toast.success(isAvailable ? `${item.name} is back on sale` : `${item.name} is marked sold out`);
  }

  const shown = items.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()));
  const groups = [...new Set(shown.map((i) => i.group))];
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="display text-2xl font-semibold">Sold out</h1>
        <Link href="/kitchen" className="text-sm text-primary underline">Back to orders</Link>
      </div>
      <p className="text-sm text-muted-foreground">Switch a dish off when it runs out. Customers cannot order it until you switch it on again.</p>
      <Input type="search" aria-label="Find a dish" placeholder="Find a dish" value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.length === 0 && <p className="text-sm text-muted-foreground">No dishes found.</p>}
      {groups.map((g) => (
        <section key={g} className="rounded-xl border bg-card p-4">
          <h2 className="text-sm font-semibold">{g}</h2>
          <ul className="divide-y">
            {shown.filter((i) => i.group === g).map((i) => (
              <li key={i.id} className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm">
                <span className={i.isAvailable ? '' : 'text-muted-foreground line-through'} translate="no">{i.name}</span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {i.isAvailable ? 'On sale' : 'Sold out'}
                  <Switch aria-label={`${i.name} on sale`} checked={i.isAvailable} disabled={busyId === i.id} onCheckedChange={(v) => toggle(i, v)} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
