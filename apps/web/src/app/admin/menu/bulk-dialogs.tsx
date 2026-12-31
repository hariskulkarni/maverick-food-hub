'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { reportApiError } from '@/lib/api-error';
import { changedPrice, type PriceChange } from '@/lib/bulk-price';
import { exactMoney } from '@/lib/checkout-helpers';
import { parsePastedItems, type PastedItem } from '@/lib/menu-paste';

type Category = { id: string; name: string; slug: string };
type Item = { id: string; name: string; price: string | number; variants?: { id: string; name: string; price: string | number }[] };

const KEEP = 'keep';
export const many = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

export const send = (url: string, body: unknown, method = 'POST') =>
  fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {
    toast.error('Not saved', { description: 'Network problem. Check your connection and try again.' });
    return null;
  });

export function Pick({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      {/* Radix reports '' when the list of options changes inside a form; no option here is empty. */}
      <Select value={value} onValueChange={(v) => v && onChange(v)}>
        <SelectTrigger id={id} className="mt-1"><SelectValue placeholder="Choose" /></SelectTrigger>
        <SelectContent>{options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

/** Change the same fields on every selected item. Anything left on "No change" stays as it is. */
export function BulkEditDialog({ items, categories, onClose, onSaved }: { items: Item[]; categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [categoryId, setCategoryId] = useState(KEEP);
  const [veg, setVeg] = useState(KEEP);
  const [spicy, setSpicy] = useState(KEEP);
  const [prep, setPrep] = useState('');
  const [mode, setMode] = useState(KEEP);
  const [amount, setAmount] = useState('');
  const [round, setRound] = useState(KEEP);

  const n = Number(amount);
  const down = mode === 'less' || mode === 'percentLess';
  const price: PriceChange | null = mode === KEEP || amount === '' || !Number.isFinite(n) || n < 0 ? null : {
    mode: mode === 'set' ? 'set' : mode.startsWith('percent') ? 'percent' : 'add',
    value: down ? -n : n,
    ...(mode !== 'set' && round !== KEEP ? { roundTo: Number(round) as 1 | 5 | 10 } : {}),
  };
  const preview = price ? items.flatMap((it) => [
    { key: it.id, name: it.name, from: Number(it.price), to: changedPrice(Number(it.price), price) },
    // A size replaces the item price, so raising or lowering prices moves the sizes too.
    ...(price.mode === 'set' ? [] : (it.variants ?? []).map((v) => ({ key: v.id, name: `${it.name} (${v.name})`, from: Number(v.price), to: changedPrice(Number(v.price), price) }))),
  ]) : [];
  const belowZero = preview.some((p) => p.to < 0);
  const sized = price?.mode === 'set' ? items.filter((it) => it.variants?.length).length : 0;

  const patch = {
    ...(categoryId !== KEEP ? { categoryId } : {}),
    ...(veg !== KEEP ? { isVeg: veg === 'veg' } : {}),
    ...(spicy !== KEEP ? { spicyLevel: Number(spicy) } : {}),
    ...(prep !== '' ? { prepTimeMin: Number(prep) } : {}),
    ...(price ? { price } : {}),
  };
  const ready = Object.keys(patch).length > 0 && !belowZero && (mode === KEEP || price !== null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try {
      const r = await send('/api/admin/menu/items/bulk', { ids: items.map((i) => i.id), patch });
      if (!r) return;
      if (!r.ok) { await reportApiError(r, 'Nothing was changed'); return; }
      const { count } = await r.json();
      toast.success(`Changed ${many(count)}`);
      onSaved();
      router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Edit {many(items.length)}</DialogTitle></DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <p className="text-sm text-muted-foreground">Only what you set here changes. Everything else stays as it is.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Pick id="bulk-category" label="Move to category" value={categoryId} onChange={setCategoryId} options={[[KEEP, 'No change'], ...categories.map((c): [string, string] => [c.id, c.name])]} />
            <Pick id="bulk-veg" label="Veg or non-veg" value={veg} onChange={setVeg} options={[[KEEP, 'No change'], ['veg', 'Veg'], ['nonveg', 'Non-veg']]} />
            <Pick id="bulk-spicy" label="Spicy level" value={spicy} onChange={setSpicy} options={[[KEEP, 'No change'], ['0', 'Mild'], ['1', '🌶️'], ['2', '🌶️🌶️'], ['3', '🌶️🌶️🌶️']]} />
            <div>
              <Label htmlFor="bulk-prep">Prep time (min)</Label>
              <Input id="bulk-prep" className="mt-1" type="number" inputMode="numeric" min={1} max={180} step={1} placeholder="No change" value={prep} onChange={(e) => setPrep(e.target.value)} />
            </div>
            <Pick id="bulk-price" label="Price" value={mode} onChange={setMode} options={[[KEEP, 'No change'], ['more', 'Increase by ₹'], ['less', 'Decrease by ₹'], ['percentMore', 'Increase by %'], ['percentLess', 'Decrease by %'], ['set', 'Set to ₹']]} />
            {mode !== KEEP && (
              <div>
                <Label htmlFor="bulk-amount">{mode.startsWith('percent') ? 'Percent' : 'Amount (₹)'}</Label>
                <Input id="bulk-amount" className="mt-1" type="number" inputMode="decimal" min={0} max={mode === 'percentLess' ? 100 : mode === 'percentMore' ? 1000 : undefined} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
            )}
            {mode !== KEEP && mode !== 'set' && (
              <Pick id="bulk-round" label="Round new prices" value={round} onChange={setRound} options={[[KEEP, 'Do not round'], ['1', 'To the nearest ₹1'], ['5', 'To the nearest ₹5'], ['10', 'To the nearest ₹10']]} />
            )}
          </div>

          {preview.length > 0 && (
            <div>
              <div className="text-sm font-medium">New prices</div>
              <ul aria-label="New prices" className="mt-1 max-h-52 divide-y overflow-y-auto rounded-lg border text-sm">
                {preview.map((p) => (
                  <li key={p.key} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 break-words" translate="no">{p.name}</span>
                    <span className="shrink-0 tabular-nums">
                      <span className="text-muted-foreground">{exactMoney(p.from)} → </span>
                      <span className={`font-semibold ${p.to < 0 ? 'text-destructive' : ''}`}>{exactMoney(p.to)}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted-foreground">
                {price?.mode === 'set'
                  ? sized > 0 && `${many(sized)} here ${sized === 1 ? 'has' : 'have'} sizes. Customers pay the size price, which does not change. Edit those sizes one by one.`
                  : 'Sizes change too. Add-on prices stay the same.'}
              </p>
              {belowZero && <p role="alert" className="mt-1 text-sm text-destructive">A price cannot go below ₹0. Use a smaller amount.</p>}
            </div>
          )}
          <Button type="submit" className="w-full" disabled={busy || !ready}>{busy ? 'Saving…' : `Change ${many(items.length)}`}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Row = PastedItem & { key: number };
const NEW = 'new';
const MAX = 100;
let lastKey = 0;
const blank = (count: number): Row[] => Array.from({ length: count }, () => ({ key: ++lastKey, name: '', price: '', isVeg: null, description: '' }));
const used = (r: Row) => !!(r.name.trim() || r.price || r.description.trim());

/** Type or paste many new items into one category and save them together. */
export function BulkAddDialog({ branchId, categories, initialCategoryId, onClose, onSaved }: {
  branchId: string; categories: Category[]; initialCategoryId?: string; onClose: () => void; onSaved: (categoryId: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [categoryId, setCategoryId] = useState(initialCategoryId ?? categories[0]?.id ?? NEW);
  const [newName, setNewName] = useState('');
  // A new category is saved before its items, so a retry after a mistake must not make it twice.
  const [made, setMade] = useState<Category[]>([]);
  const [rows, setRows] = useState<Row[]>(() => blank(5));
  const [taken, setTaken] = useState<string[]>([]);

  const all = [...categories, ...made.filter((m) => !categories.some((c) => c.id === m.id))];
  const filled = rows.filter(used);
  const missing = (r: Row) => used(r) && (!r.name.trim() || r.price === '' || r.isVeg === null);
  const ready = filled.length > 0 && !filled.some(missing) && (categoryId !== NEW || newName.trim() !== '');
  const set = (key: number, change: Partial<Row>) => setRows((p) => p.map((r) => (r.key === key ? { ...r, ...change } : r)));

  function paste(e: React.ClipboardEvent, key: number) {
    const text = e.clipboardData.getData('text');
    if (!/[\n\t]/.test(text.trim())) return; // one plain value: let the box take it
    e.preventDefault();
    const items = parsePastedItems(text);
    const at = rows.findIndex((r) => r.key === key);
    // Fills this row and the empty ones after it, and never writes over something already typed.
    const before = rows.slice(0, at);
    const rest = rows.slice(at).filter(used);
    const room = MAX - before.length - rest.length;
    setRows([...before, ...items.slice(0, room).map((i) => ({ ...i, key: ++lastKey })), ...rest]);
    if (items.length > room) toast.warning(`Only the first ${many(room)} fit. Save these, then add the rest.`);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setTaken([]);
    try {
      let target = categoryId;
      if (target === NEW) {
        const same = all.find((c) => c.name.trim().toLowerCase() === newName.trim().toLowerCase());
        if (same) target = same.id;
        else {
          const base = newName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category';
          let slug = base;
          for (let i = 2; all.some((c) => c.slug === slug); i++) slug = `${base}-${i}`;
          const r = await send('/api/admin/menu/categories', { branchId, name: newName.trim(), slug });
          if (!r) return;
          if (!r.ok) { await reportApiError(r, 'Could not add the category'); return; }
          const c: Category = await r.json();
          setMade((p) => [...p, c]);
          target = c.id;
        }
        setCategoryId(target);
      }
      const r = await send('/api/admin/menu/items/bulk-add', {
        branchId,
        categoryId: target,
        items: filled.map((i) => ({ name: i.name.trim(), price: Number(i.price), isVeg: i.isVeg, ...(i.description.trim() ? { description: i.description.trim() } : {}) })),
      });
      if (!r) return;
      if (!r.ok) {
        const body = (await reportApiError(r, 'Nothing was added')) as { duplicates?: string[] };
        setTaken((body.duplicates ?? []).map((d) => d.toLowerCase()));
        router.refresh(); // a category made just now must show
        return;
      }
      const { count } = await r.json();
      toast.success(`Added ${many(count)}`);
      onSaved(target);
      router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => {
      if (o || busy) return;
      if (filled.length > 0 && !confirm('Close without saving these items?')) return;
      onClose();
    }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Add many items</DialogTitle></DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Pick id="add-category" label="Category" value={categoryId} onChange={setCategoryId} options={[...all.map((c): [string, string] => [c.id, c.name]), [NEW, '+ New category']]} />
            {categoryId === NEW && (
              <div>
                <Label htmlFor="add-new-category">New category name</Label>
                <Input id="add-new-category" className="mt-1" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Starters" />
              </div>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Type the items, or copy rows from a spreadsheet and paste them into a name box: name, price, veg or non-veg, description.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Mark every item:</span>
            {([[true, 'Veg'], [false, 'Non-veg']] as const).map(([v, l]) => (
              <Button key={l} type="button" size="sm" variant="outline" disabled={filled.length === 0} onClick={() => setRows((p) => p.map((r) => (used(r) ? { ...r, isVeg: v } : r)))}>{l}</Button>
            ))}
          </div>
          <ul className="space-y-2">
            {rows.map((r, i) => {
              const dup = taken.includes(r.name.trim().toLowerCase());
              const n = i + 1;
              return (
                <li key={r.key} className={`rounded-lg border p-2 ${dup ? 'border-destructive' : ''}`}>
                  <div className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[2fr_90px_auto_2fr_auto]">
                    <Input aria-label={`Item ${n} name`} aria-invalid={dup} maxLength={120} placeholder="Item name" value={r.name} onPaste={(e) => paste(e, r.key)} onChange={(e) => set(r.key, { name: e.target.value })} />
                    <Input aria-label={`Item ${n} price`} className="w-24 sm:w-full" type="number" inputMode="decimal" min={0} step="0.01" placeholder="₹" value={r.price} onChange={(e) => set(r.key, { price: e.target.value })} />
                    <div role="group" aria-label={`Item ${n} veg or non-veg`} className="col-span-2 flex gap-1 sm:col-span-1">
                      {([[true, 'Veg'], [false, 'Non-veg']] as const).map(([v, l]) => (
                        <button key={l} type="button" aria-pressed={r.isVeg === v} onClick={() => set(r.key, { isVeg: v })}
                          className={`h-10 flex-1 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium ${r.isVeg === v ? (v ? 'border-success bg-success/10 text-success' : 'border-destructive bg-destructive/10 text-destructive') : 'text-muted-foreground hover:bg-accent'}`}>
                          {l}
                        </button>
                      ))}
                    </div>
                    <Input aria-label={`Item ${n} description`} maxLength={500} placeholder="Description (optional)" value={r.description} onChange={(e) => set(r.key, { description: e.target.value })} />
                    <Button type="button" size="icon" variant="ghost" aria-label={`Remove item ${n}`} onClick={() => setRows((p) => (p.length > 1 ? p.filter((x) => x.key !== r.key) : blank(1)))}><X className="size-4" /></Button>
                  </div>
                  {dup && <p className="mt-1 text-xs text-destructive">This name is already on your menu or repeated here.</p>}
                </li>
              );
            })}
          </ul>
          <Button type="button" size="sm" variant="outline" disabled={rows.length >= MAX} onClick={() => setRows((p) => [...p, ...blank(Math.min(5, MAX - p.length))])}><Plus className="size-4" /> More rows</Button>
          {filled.some(missing) && <p className="text-sm text-muted-foreground">Every item needs a name, a price, and veg or non-veg.</p>}
          <Button type="submit" className="w-full" disabled={busy || !ready}>{busy ? 'Saving…' : `Add ${many(filled.length)}`}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
