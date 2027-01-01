'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { reportApiError } from '@/lib/api-error';
import { parsePastedItems } from '@/lib/menu-paste';
import type { Entry } from '@/server/menu-history';
import type { AddonGroup, SameGroup } from '@/server/menu-tools';
import { Pick, send } from './bulk-dialogs';
import { ChangeList } from './change-list';

type Category = { id: string; name: string };
type Dish = { id: string; name: string; categoryId: string; isVeg: boolean };
type Known = AddonGroup & { itemIds: string[] };
type Row = { key: number; name: string; price: string; isDefault: boolean };

const NEW = 'new';
const MAX = 50;
let lastKey = 0;
const blank = (n: number): Row[] => Array.from({ length: n }, () => ({ key: ++lastKey, name: '', price: '', isDefault: false }));
const dishes = (n: number) => `${n} ${n === 1 ? 'dish' : 'dishes'}`;

/** One add-on group for many dishes: whole categories, or dishes picked one by one. */
export function AddonsDialog({ branchId, categories, items, initialItemIds, onClose }: {
  branchId: string; categories: Category[]; items: Dish[]; initialItemIds?: string[]; onClose: () => void;
}) {
  const router = useRouter();
  const [action, setAction] = useState<'save' | 'remove'>('save');
  const [known, setKnown] = useState<Known[]>([]);
  const [from, setFrom] = useState(NEW);
  const [name, setName] = useState('');
  const [required, setRequired] = useState(false);
  const [least, setLeast] = useState('0');
  const [most, setMost] = useState('1');
  const [rows, setRows] = useState<Row[]>(() => blank(3));
  const [chosen, setChosen] = useState(() => new Set(initialItemIds));
  const [food, setFood] = useState('all');
  const [same, setSame] = useState<SameGroup>('update');
  const [preview, setPreview] = useState<Entry[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/admin/menu/addons?branchId=${branchId}`).then(async (r) => {
      if (r.ok) setKnown((await r.json()).groups);
      else await reportApiError(r, 'Could not list your add-ons');
    }).catch(() => toast.error('Could not list your add-ons', { description: 'Network problem. Check your connection and try again.' }));
  }, [branchId]);

  const names = useMemo(() => [...new Map(known.map((g) => [g.name.trim().toLowerCase(), g.name])).entries()], [known]);
  const removing = action === 'remove';
  const has = useMemo(() => new Set(known.filter((g) => g.name.trim().toLowerCase() === (removing ? from : name.trim().toLowerCase())).flatMap((g) => g.itemIds)), [known, removing, from, name]);
  const offered = items.filter((i) => (food === 'all' || i.isVeg === (food === 'veg')) && (!removing || has.has(i.id)));
  const picked = offered.filter((i) => chosen.has(i.id));
  const already = picked.filter((i) => has.has(i.id)).length;

  const filled = rows.filter((r) => r.name.trim() || r.price);
  const min = required ? Math.max(1, Number(least)) : Number(least);
  const problem = removing ? (from === NEW ? 'Choose the add-on group to remove.' : null)
    : !name.trim() ? 'Give the group a name.'
    : filled.length === 0 ? 'Add at least one add-on.'
    : filled.some((r) => !r.name.trim()) ? 'Every add-on needs a name.'
    : new Set(filled.map((r) => r.name.trim().toLowerCase())).size < filled.length ? 'Two add-ons have the same name.'
    : min > Number(most) ? '"Choose at least" is more than "Choose at most".'
    : min > filled.length ? 'There are fewer add-ons than a customer must choose.'
    : filled.filter((r) => r.isDefault).length > Number(most) ? 'More add-ons are ticked at first than a customer may choose.'
    : null;
  const stop = problem ?? (picked.length === 0 ? 'Choose at least one dish.' : null);

  function start(v: string) {
    setFrom(v);
    const g = known[Number(v)];
    if (removing || v === NEW || !g) return;
    setName(g.name);
    setRequired(g.required);
    setLeast(String(g.minSelect));
    setMost(String(Math.max(1, g.maxSelect)));
    setRows(g.options.map((o) => ({ key: ++lastKey, name: o.name, price: String(o.priceDelta), isDefault: o.isDefault })));
  }
  const set = (key: number, change: Partial<Row>) => setRows((p) => p.map((r) => (r.key === key ? { ...r, ...change } : r)));
  function paste(e: React.ClipboardEvent, key: number) {
    const text = e.clipboardData.getData('text');
    if (!/[\n\t]/.test(text.trim())) return; // one plain value: let the box take it
    e.preventDefault();
    const at = rows.findIndex((r) => r.key === key);
    const rest = rows.slice(at).filter((r) => r.name.trim() || r.price);
    const pasted = parsePastedItems(text).map((i): Row => ({ key: ++lastKey, name: i.name, price: i.price, isDefault: false }));
    const all = [...rows.slice(0, at), ...pasted, ...rest];
    if (all.length > MAX) toast.warning(`A group holds at most ${MAX} add-ons. The rest was left out.`);
    setRows(all.slice(0, MAX));
  }
  const toggle = (ids: string[], on: boolean) => setChosen((p) => {
    const n = new Set(p);
    for (const i of ids) if (on) n.add(i); else n.delete(i);
    return n;
  });

  async function run(look: boolean) {
    if (stop || busy) return;
    setBusy(true);
    try {
      const target = { branchId, itemIds: picked.map((i) => i.id), preview: look };
      const r = await send('/api/admin/menu/addons', removing ? { action, name: from, ...target } : {
        action, same, ...target,
        group: { name: name.trim(), required, minSelect: Number(least), maxSelect: Number(most), options: filled.map((o) => ({ name: o.name.trim(), priceDelta: Number(o.price || 0), isDefault: o.isDefault })) },
      });
      if (!r) return;
      if (!r.ok) { await reportApiError(r, look ? 'Could not check it' : 'Nothing was changed'); return; }
      const body = await r.json();
      if (look) { setPreview(body.entries); return; }
      toast.success(`Changed ${dishes(body.count)}`, { description: 'You can undo it in History and undo.' });
      onClose();
      router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => {
      if (o || busy) return;
      if (!removing && filled.length > 0 && !confirm('Close without saving these add-ons?')) return;
      onClose();
    }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Add-ons for many dishes</DialogTitle></DialogHeader>
        {preview ? (
          <div className="space-y-4">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setPreview(null)}><ArrowLeft className="size-4" /> Back</Button>
            <ChangeList entries={preview} />
            <Button type="button" className="w-full" disabled={busy || preview.length === 0} onClick={() => run(false)}>
              {busy ? 'Saving…' : preview.length === 0 ? 'Nothing to change' : `${removing ? 'Remove from' : 'Save on'} ${dishes(preview.length)}`}
            </Button>
          </div>
        ) : (
          <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(true); }}>
            <div role="group" aria-label="What to do" className="flex gap-2">
              {([['save', 'Add or change'], ['remove', 'Remove']] as const).map(([v, l]) => (
                <Button key={v} type="button" size="sm" variant={action === v ? 'default' : 'outline'} aria-pressed={action === v} onClick={() => { setAction(v); setFrom(NEW); }}>{l}</Button>
              ))}
            </div>

            {removing ? (
              names.length === 0 ? <p className="text-sm text-muted-foreground">No dish on this menu has add-ons yet.</p>
                : <Pick id="addons-remove" label="Add-on group to remove" value={from === NEW ? '' : from} onChange={setFrom} options={names} />
            ) : (
              <>
                {known.length > 0 && (
                  <Pick id="addons-from" label="Start from" value={from} onChange={start}
                    options={[[NEW, 'A new group'], ...known.map((g, i): [string, string] => [String(i), `${g.name}: ${g.options.map((o) => o.name).join(', ').slice(0, 60) || 'empty'} (${dishes(g.itemIds.length)})`])]} />
                )}
                <div>
                  <Label htmlFor="addons-name">Group name</Label>
                  <Input id="addons-name" className="mt-1" maxLength={120} placeholder="e.g. Extra toppings" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <label className="col-span-2 flex items-center justify-between gap-3 rounded-lg border p-3 text-sm sm:col-span-1">Must choose<Switch checked={required} onCheckedChange={(v) => setRequired(!!v)} aria-label="Must choose" /></label>
                  <div><Label htmlFor="addons-least">Choose at least</Label><Input id="addons-least" className="mt-1" type="number" inputMode="numeric" min={0} max={MAX} step={1} required value={least} onChange={(e) => setLeast(e.target.value)} /></div>
                  <div><Label htmlFor="addons-most">Choose at most</Label><Input id="addons-most" className="mt-1" type="number" inputMode="numeric" min={1} max={MAX} step={1} required value={most} onChange={(e) => setMost(e.target.value)} /></div>
                </div>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Add-ons</legend>
                  <p className="text-xs text-muted-foreground">Leave the price empty if it is free. You can also paste two columns from a spreadsheet: name and price.</p>
                  {rows.map((r, i) => (
                    <div key={r.key} className="grid grid-cols-[1fr_5.5rem_auto] items-center gap-2 sm:grid-cols-[1fr_6rem_auto_auto]">
                      <Input aria-label={`Add-on ${i + 1} name`} maxLength={120} placeholder="e.g. Extra cheese" value={r.name} onPaste={(e) => paste(e, r.key)} onChange={(e) => set(r.key, { name: e.target.value })} />
                      <Input aria-label={`Add-on ${i + 1} extra price`} type="number" inputMode="decimal" min={0} max={100000} step="0.01" placeholder="+ ₹0" value={r.price} onChange={(e) => set(r.key, { price: e.target.value })} />
                      <label className="order-last col-span-3 flex items-center gap-2 text-xs sm:order-none sm:col-span-1"><input type="checkbox" className="size-4 accent-primary" aria-label={`Add-on ${i + 1} ticked at first`} checked={r.isDefault} onChange={(e) => set(r.key, { isDefault: e.target.checked })} /> Ticked at first</label>
                      <Button type="button" size="icon" variant="ghost" aria-label={`Remove add-on ${i + 1}`} onClick={() => setRows((p) => (p.length > 1 ? p.filter((x) => x.key !== r.key) : blank(1)))}><X className="size-4" /></Button>
                    </div>
                  ))}
                  <Button type="button" size="sm" variant="outline" disabled={rows.length >= MAX} onClick={() => setRows((p) => [...p, ...blank(1)])}><Plus className="size-4" /> Another add-on</Button>
                </fieldset>
              </>
            )}

            <div className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-[1fr_12rem] sm:items-end">
                <p className="text-sm"><b>Which dishes?</b> <span className="text-muted-foreground">Tick a category for all its dishes, or open it to choose.</span></p>
                <Pick id="addons-food" label="Show" value={food} onChange={setFood} options={[['all', 'Veg and non-veg'], ['veg', 'Only veg'], ['nonveg', 'Only non-veg']]} />
              </div>
              <div className="max-h-72 divide-y overflow-y-auto rounded-lg border">
                {categories.map((c) => {
                  const mine = offered.filter((i) => i.categoryId === c.id);
                  const on = mine.filter((i) => chosen.has(i.id)).length;
                  if (mine.length === 0) return null;
                  return (
                    <details key={c.id} open={on > 0 && on < mine.length ? true : undefined}>
                      <summary className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                        <input type="checkbox" className="size-5 shrink-0 accent-primary" aria-label={`All dishes in ${c.name}`} checked={on === mine.length}
                          ref={(el) => { if (el) el.indeterminate = on > 0 && on < mine.length; }} onClick={(e) => e.stopPropagation()} onChange={(e) => toggle(mine.map((i) => i.id), e.target.checked)} />
                        <span className="min-w-0 flex-1 break-words font-medium" translate="no">{c.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{on} of {mine.length}</span>
                      </summary>
                      {mine.map((i) => (
                        <label key={i.id} className="flex min-h-10 cursor-pointer items-center gap-3 py-1.5 pl-9 pr-3 text-sm">
                          <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={chosen.has(i.id)} onChange={(e) => toggle([i.id], e.target.checked)} />
                          <span className="min-w-0 break-words">{i.name}{!removing && has.has(i.id) && <span className="text-xs text-muted-foreground"> · has it already</span>}</span>
                        </label>
                      ))}
                    </details>
                  );
                })}
                {offered.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">No dishes to show.</p>}
              </div>
            </div>

            {!removing && already > 0 && (
              <Pick id="addons-same" label={`${dishes(already)} already ${already === 1 ? 'has' : 'have'} "${name.trim()}"`} value={same} onChange={(v) => setSame(v as SameGroup)}
                options={[['update', 'Update it, and keep its other add-ons'], ['replace', 'Make it exactly like this'], ['skip', 'Leave it as it is']]} />
            )}
            {stop && <p className="text-sm text-muted-foreground">{stop}</p>}
            <Button type="submit" className="w-full" disabled={busy || !!stop}>{busy ? 'Checking…' : `See what will change on ${dishes(picked.length)}`}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
