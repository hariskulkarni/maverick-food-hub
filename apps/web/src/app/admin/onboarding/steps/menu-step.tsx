'use client';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Download, FileSpreadsheet, LayoutTemplate, Loader2, PencilLine, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { reportApiError } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { markOf } from '@/lib/veg-mark';
import { VegChoice } from '@/components/veg-choice';
import { MENU_TEMPLATES, buildExampleCsv, type MenuTemplate } from '@/lib/onboarding/menu-templates';
import type { ApplyResult } from '@/server/menu-io';
import { send } from '../../menu/bulk-dialogs';
import { ImportFlow } from '../../menu/import-flow';
import { ImportReview } from '../../menu/import-review';
import { StepFrame, Field, SampleItemCard, VegDot } from '../parts';
import type { StepProps } from '../wizard-client';

type Path = 'template' | 'csv' | 'manual';
const PATHS: { key: Path; title: string; hint: string; icon: typeof LayoutTemplate }[] = [
  { key: 'template', title: 'Start from a template', hint: 'Pick your cuisine, edit names and prices, add in one click.', icon: LayoutTemplate },
  { key: 'csv', title: 'Import a spreadsheet', hint: 'Already have your menu in Excel/Sheets? Upload a CSV.', icon: FileSpreadsheet },
  { key: 'manual', title: 'Add dishes one by one', hint: 'Best for a small menu or a few signature dishes.', icon: PencilLine },
];

export function MenuStep({ data, complete, refresh }: StepProps) {
  const [path, setPath] = useState<Path>(data.menu.itemCount > 0 ? 'manual' : 'template');
  const ready = data.menu.availableCount > 0;
  const accent = data.storefront.branding.accentColor;

  return (
    <StepFrame
      title="Menu"
      intro={`Choose whichever is fastest for you. You can mix them, and everything stays editable later under Menu.${data.branches.filter((b) => b.isActive).length > 1 ? ' Dishes are added to your first branch; use Copy to other outlets under Menu for the others.' : ''}`}
      why="Customers can only order dishes that are marked available and priced above ₹0. Clear names, honest descriptions and veg/non-veg marks reduce wrong orders and refunds."
      example={<>Category <b>Main Course</b> → dish <b>Paneer Butter Masala</b>, ₹280, veg, mild, “Paneer in a buttery tomato-cashew gravy.” Customers see it exactly like the card below.</>}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {PATHS.map((p) => (
          <button key={p.key} type="button" onClick={() => setPath(p.key)}
            className={cn('rounded-xl border p-3 text-left transition-colors', path === p.key ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-accent')}>
            <p.icon className="size-5 text-primary" />
            <div className="mt-1.5 text-sm font-semibold">{p.title}</div>
            <div className="text-xs text-muted-foreground">{p.hint}</div>
          </button>
        ))}
      </div>

      {path === 'template' && <TemplatePath accent={accent} onApplied={refresh} />}
      {path === 'csv' && <CsvPath onApplied={refresh} />}
      {path === 'manual' && <ManualPath accent={accent} categories={data.menu.categories} onApplied={refresh} />}

      <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm">
            <span className="font-semibold">Your menu now:</span> {data.menu.itemCount} dish{data.menu.itemCount === 1 ? '' : 'es'} in {data.menu.categories.length} categor{data.menu.categories.length === 1 ? 'y' : 'ies'}, {data.menu.availableCount} available to order.
          </div>
          <Link href="/admin/menu" className="text-xs text-primary hover:underline">Open full menu editor (photos, sizes, add-ons)</Link>
        </div>
        {data.menu.recent.length > 0 && (
          <div className="grid gap-2 md:grid-cols-2">
            {data.menu.recent.slice(0, 4).map((it, idx) => <SampleItemCard key={idx} item={it} accent={accent} />)}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {!ready && <span className="text-xs text-muted-foreground">Add at least one available dish to continue.</span>}
        <Button onClick={complete} disabled={!ready}>Continue</Button>
      </div>
    </StepFrame>
  );
}

/** Saves dishes; when one may be a dish or a category there is already, the person decides first. */
function useAddDishes(url: string, errorTitle: string, onAdded: (result: ApplyResult) => void) {
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Record<string, unknown> | null>(null);
  async function add(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await send(url, body);
      if (!r) return;
      if (r.ok) { onAdded(await r.json()); return; }
      if ((await r.clone().json().catch(() => null))?.reason === 'questions') setReview(body);
      else await reportApiError(r, errorTitle);
    } finally { setBusy(false); }
  }
  const dialog = review && (
    <Dialog open onOpenChange={(o) => !o && setReview(null)}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Check before adding</DialogTitle></DialogHeader>
        <ImportReview url={url} body={review} onDone={(result) => { setReview(null); onAdded(result); }} />
      </DialogContent>
    </Dialog>
  );
  return { add, busy, dialog };
}

// ── Template path ────────────────────────────────────────────────────────────

interface Row { include: boolean; name: string; price: string; category: string }

function TemplatePath({ accent, onApplied }: { accent: string; onApplied: () => void }) {
  const [tpl, setTpl] = useState<MenuTemplate>(MENU_TEMPLATES[0]!);
  const [rows, setRows] = useState<Row[]>(() => toRows(MENU_TEMPLATES[0]!));
  const { add, busy, dialog } = useAddDishes('/api/admin/onboarding/menu-template', 'Could not add the template', (res) => {
    toast.success(`Added ${res.created} dish${res.created === 1 ? '' : 'es'}${res.updated ? `, updated ${res.updated}` : ''} in ${res.categoriesCreated} new categor${res.categoriesCreated === 1 ? 'y' : 'ies'}.`);
    onApplied();
  });
  function toRows(t: MenuTemplate): Row[] { return t.items.map((i) => ({ include: true, name: i.name, price: String(i.price), category: i.category })); }
  const pick = (t: MenuTemplate) => { setTpl(t); setRows(toRows(t)); };
  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...p } : r)));
  const rowError = (r: Row) => (!r.include ? null : !r.name.trim() ? 'Name required' : !(Number(r.price) > 0) ? 'Price must be above ₹0' : null);
  const errors = rows.map(rowError);
  const included = rows.filter((r) => r.include).length;
  const firstIncluded = rows.findIndex((r) => r.include);

  function apply() {
    if (errors.some(Boolean)) { toast.error('Fix the highlighted rows first.'); return; }
    if (included === 0) { toast.error('Tick at least one dish.'); return; }
    add({
      templateId: tpl.id,
      selections: rows.map((r, index) => ({ index, include: r.include, name: r.name, price: Number(r.price), category: r.category })),
    });
  }

  return (
    <div className="space-y-4">
      {dialog}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0">
        {MENU_TEMPLATES.map((t) => (
          <button key={t.id} type="button" onClick={() => pick(t)}
            className={cn('shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium', t.id === tpl.id ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent')}>
            {t.title}
          </button>
        ))}
      </div>
      <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs">
        <AlertTriangle className="size-4 shrink-0 text-warning mt-0.5" />
        <div><b>These are editable samples</b> — typical {tpl.title} dishes at typical city prices. Untick what you don&apos;t serve and change names and prices to match your real menu before adding. {tpl.blurb}</div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full max-w-full min-w-[520px] text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr><th className="p-2 w-10">Add</th><th className="p-2">Dish</th><th className="p-2">Category</th><th className="p-2 w-28">Price (₹)</th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={cn('border-t align-top', !r.include && 'opacity-50')}>
                  <td className="p-2"><input type="checkbox" aria-label={`Include ${r.name}`} checked={r.include} onChange={(e) => patch(i, { include: e.target.checked })} className="mt-2.5 size-4" /></td>
                  <td className="p-2">
                    <div className="flex items-center gap-1.5"><VegDot veg={tpl.items[i]!.isVeg} /><Input value={r.name} onChange={(e) => patch(i, { name: e.target.value })} className="h-9" /></div>
                    {errors[i] && <div className="text-[11px] text-destructive mt-1">{errors[i]}</div>}
                  </td>
                  <td className="p-2"><Input value={r.category} onChange={(e) => patch(i, { category: e.target.value })} className="h-9" /></td>
                  <td className="p-2"><Input inputMode="decimal" value={r.price} onChange={(e) => patch(i, { price: e.target.value })} className="h-9" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">How a dish will look</div>
          {firstIncluded >= 0 && (
            <SampleItemCard sample accent={accent} item={{ ...tpl.items[firstIncluded]!, name: rows[firstIncluded]!.name, price: Number(rows[firstIncluded]!.price) || 0, category: rows[firstIncluded]!.category }} />
          )}
          <p className="text-[11px] text-muted-foreground">Add photos later in the menu editor — dishes with photos sell noticeably better.</p>
        </div>
      </div>
      <div className="flex justify-end">
        <Button onClick={apply} disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />} Add {included} dish{included === 1 ? '' : 'es'} to my menu</Button>
      </div>
    </div>
  );
}

// ── CSV path ─────────────────────────────────────────────────────────────────

function CsvPath({ onApplied }: { onApplied: () => void }) {
  function downloadExample() {
    const blob = new Blob([buildExampleCsv()], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'flavrly-menu-example.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Download the example or an empty template and open it in Excel or Google Sheets.</li>
        <li>Keep the first row with the column names. One dish per row: <b>Category, Item Name, Price and Veg</b> are needed. Veg is “Veg” or “Non-Veg”.</li>
        <li>Save it as .xlsx or .csv and upload it here. We check every row and show what to fix before anything is saved.</li>
      </ol>
      <Button type="button" variant="outline" onClick={downloadExample}><Download className="size-4" /> Example CSV</Button>
      <ImportFlow categories={[]} onSaved={onApplied} />
    </div>
  );
}

// ── Manual path ──────────────────────────────────────────────────────────────

function ManualPath({ accent, categories, onApplied }: { accent: string; categories: string[]; onApplied: () => void }) {
  const blank = { category: categories[0] ?? 'Main Course', name: '', description: '', price: '', isVeg: null as boolean | null, spicyLevel: 0, prepTimeMin: 20 };
  const [f, setF] = useState(blank);
  const [touched, setTouched] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const isVeg = markOf(f.isVeg, f.name, f.category);
  const errors = {
    category: f.category.trim() ? null : 'Category is required, e.g. Starters.',
    name: f.name.trim() ? null : 'Dish name is required.',
    price: Number(f.price) > 0 ? null : 'Enter a price above ₹0, e.g. 280.',
    isVeg: isVeg === null ? 'Choose veg or non-veg. Egg counts as non-veg.' : null,
  };
  const invalid = Object.values(errors).some(Boolean);
  const { add: send, busy, dialog } = useAddDishes('/api/admin/menu/import/apply', 'Could not add the dish', (res) => {
    if (res.created + res.updated === 0) { toast.error('Not added', { description: 'This dish is already on your menu, or a value cannot be used. Change it in the menu editor.' }); return; }
    toast.success(`${f.name} added`);
    setAdded((a) => [f.name, ...a]);
    setF({ ...blank, category: f.category });
    setTouched(false);
    onApplied();
  });

  function add() {
    setTouched(true);
    if (invalid) return;
    send({
      mode: 'add',
      rows: [{ category: f.category.trim(), name: f.name.trim(), description: f.description.trim() || undefined, price: Number(f.price), isVeg, spicyLevel: f.spicyLevel, prepTimeMin: f.prepTimeMin, isAvailable: true }],
    });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      {dialog}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" required error={touched ? errors.category : null} hint="Pick one or type a new one.">
          <Input list="onb-categories" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Main Course" />
          <datalist id="onb-categories">
            {[...new Set([...categories, 'Starters', 'Main Course', 'Breads', 'Rice & Biryani', 'Desserts', 'Beverages'])].map((c) => <option key={c} value={c} />)}
          </datalist>
        </Field>
        <Field label="Dish name" required error={touched ? errors.name : null}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Paneer Butter Masala" />
        </Field>
        <Field label="Description" className="sm:col-span-2" hint="What's in it, portion size. e.g. “Paneer in a buttery tomato-cashew gravy. Serves 1–2.”">
          <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Paneer in a buttery tomato-cashew gravy." />
        </Field>
        <Field label="Price (₹)" required error={touched ? errors.price : null}>
          <Input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="280" />
        </Field>
        <Field label="Spice level" hint="0 none · 1 mild · 2 medium · 3 hot">
          <select value={f.spicyLevel} onChange={(e) => setF({ ...f, spicyLevel: Number(e.target.value) })} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
            {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{['None', 'Mild', 'Medium', 'Hot'][n]}</option>)}
          </select>
        </Field>
        <Field label="Veg or non-veg" required error={touched ? errors.isVeg : null}>
          <VegChoice label="Veg or non-veg" name={f.name} value={isVeg} onChange={(v) => setF({ ...f, isVeg: v })} />
        </Field>
        <Field label="Prep time (minutes)">
          <Input type="number" min={1} max={180} value={f.prepTimeMin} onChange={(e) => setF({ ...f, prepTimeMin: Number(e.target.value) || 20 })} />
        </Field>
        <div className="sm:col-span-2 flex justify-end">
          <Button onClick={add} disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />} Add dish</Button>
        </div>
      </div>
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Live preview</div>
        <SampleItemCard accent={accent} item={{ name: f.name || 'Paneer Butter Masala', description: f.description || 'Paneer in a buttery tomato-cashew gravy.', price: Number(f.price) || 280, isVeg: isVeg ?? !f.name, category: f.category }} sample={!f.name} />
        {added.length > 0 && (
          <ul className="space-y-1 text-xs">
            {added.map((n, i) => <li key={i} className="flex items-center gap-1.5 text-success"><CheckCircle2 className="size-3.5" /> {n}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
