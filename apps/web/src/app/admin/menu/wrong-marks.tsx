'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { reportApiError } from '@/lib/api-error';
import { saysNonVeg } from '@/lib/veg-mark';
import { many, send } from './bulk-dialogs';

type Dish = { id: string; name: string; categoryId: string; isVeg: boolean };

/** Dishes with the green mark whose name, or category, says meat, fish or egg. One button makes the ticked ones non-veg. */
export function WrongMarks({ items, categories }: { items: Dish[]; categories: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  /** Ticked or not by the person. Otherwise: ticked when the name itself says it. */
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const list = items.map((i) => ({ ...i, category: categories.find((c) => c.id === i.categoryId)?.name ?? '' })).filter((i) => i.isVeg && saysNonVeg(i.name, i.category));
  if (list.length === 0) return null;
  const ticked = list.filter((i) => ticks[i.id] ?? saysNonVeg(i.name));

  async function correct() {
    setBusy(true);
    try {
      const r = await send('/api/admin/menu/items/bulk', { ids: ticked.map((i) => i.id), patch: { isVeg: false } });
      if (!r) return;
      if (!r.ok) { await reportApiError(r, 'Nothing was changed'); return; }
      toast.success(`Changed ${many((await r.json()).count)}`);
      router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <details open className="mb-4 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">{list.length === 1 ? '1 dish may carry the wrong mark' : `${list.length} dishes may carry the wrong mark`}</summary>
      <p className="mt-2">They are marked veg, but the name or the category says meat, fish or egg. Egg counts as non-veg. Untick a dish that really is vegetarian.</p>
      <ul className="my-2 max-h-72 divide-y overflow-y-auto rounded-lg border bg-background">
        {list.map((i) => (
          <li key={i.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
              <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={ticked.some((t) => t.id === i.id)} onChange={(e) => { const on = e.target.checked; setTicks((p) => ({ ...p, [i.id]: on })); }} />
              <span className="min-w-0 break-words" translate="no">{i.name} <span className="text-xs text-muted-foreground">· {i.category}</span></span>
            </label>
          </li>
        ))}
      </ul>
      <Button type="button" size="sm" disabled={busy || ticked.length === 0} onClick={correct}>{busy ? 'Saving…' : `Mark ${many(ticked.length)} non-veg`}</Button>
    </details>
  );
}
