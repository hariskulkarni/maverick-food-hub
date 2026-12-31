'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Copy, Download, FileSpreadsheet, History, ImagePlus, ListPlus, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { reportApiError } from '@/lib/api-error';
import type { Entry } from '@/server/menu-history';
import { AddonsDialog } from './addons-dialog';
import { send } from './bulk-dialogs';
import { ChangeList, Checks } from './change-list';
import { ImportFlow } from './import-flow';
import { PhotosDialog } from './photos-dialog';

type Category = { id: string; name: string };
export type Tool = { name: 'download' | 'import' | 'addons' | 'photos' | 'copy' | 'history'; categoryId?: string; itemIds?: string[] };
const BUTTONS: [Tool['name'], string, typeof Copy][] = [
  ['import', 'Upload a menu', Upload], ['download', 'Download the menu', Download], ['addons', 'Add-ons for many dishes', ListPlus], ['photos', 'Add many photos', ImagePlus], ['copy', 'Copy to other outlets', Copy], ['history', 'History and undo', History],
];

const plural = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const get = (url: string) => fetch(url).catch(() => null);

export function MenuTools({ branchId, categories, items, canImport, open, onOpen }: {
  branchId: string; categories: Category[]; items: any[]; canImport: boolean; open: Tool | null; onOpen: (t: Tool | null) => void;
}) {
  const router = useRouter();
  const close = () => onOpen(null);
  const props = { branchId, categories, onClose: close };
  return (
    <Card className="mb-6">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center gap-2"><FileSpreadsheet className="size-5 text-primary" /><h2 className="font-semibold">Menu tools</h2></div>
        <p className="text-sm text-muted-foreground">Change many dishes at once in Excel or Google Sheets: download your menu, edit it, and upload it again. You see every change before it is saved, and you can undo it.</p>
        <div className="grid gap-2 sm:flex sm:flex-wrap">
          {BUTTONS.filter(([name]) => canImport || name !== 'import').map(([name, label, Icon]) => (
            <Button key={name} type="button" variant="outline" className="justify-start" onClick={() => onOpen({ name })}><Icon className="size-4" /> {label}</Button>
          ))}
        </div>
      </CardContent>
      {open?.name === 'download' && <DownloadDialog {...props} />}
      {open?.name === 'import' && (
        <Dialog open onOpenChange={(o) => !o && close()}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Upload a menu</DialogTitle></DialogHeader>
            <ImportFlow branchId={branchId} categories={categories} initialCategoryId={open.categoryId} onSaved={() => router.refresh()} />
          </DialogContent>
        </Dialog>
      )}
      {open?.name === 'addons' && <AddonsDialog {...props} items={items} initialItemIds={open.itemIds} />}
      {open?.name === 'photos' && <PhotosDialog {...props} items={items} />}
      {open?.name === 'copy' && <CopyDialog {...props} />}
      {open?.name === 'history' && <HistoryDialog branchId={branchId} onClose={close} />}
    </Card>
  );
}

function DownloadDialog({ branchId, categories, onClose }: { branchId: string; categories: Category[]; onClose: () => void }) {
  const [chosen, setChosen] = useState(categories.map((c) => c.id));
  const url = `/api/admin/menu/export?branchId=${branchId}${chosen.length < categories.length ? `&categories=${chosen.join(',')}` : ''}`;
  const none = chosen.length === 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Download the menu</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">An Excel file with your categories, dishes, sizes and add-ons. Edit it and upload it again to change many dishes at once.</p>
        {categories.length > 0 && <Checks label="Categories" options={categories} value={chosen} onChange={setChosen} />}
        <div className="grid gap-2">
          <Button asChild={!none || categories.length === 0} disabled={none}><a href={url} download><Download className="size-4" /> Download with dishes</a></Button>
          <Button asChild={!none || categories.length === 0} disabled={none} variant="outline"><a href={`${url}&blank=1`} download><Download className="size-4" /> Download empty, to fill in</a></Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface Target { id: string; name: string; restaurant: string; managed: boolean }

function CopyDialog({ branchId, categories, onClose }: { branchId: string; categories: Category[]; onClose: () => void }) {
  const router = useRouter();
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [chosen, setChosen] = useState(categories.map((c) => c.id));
  const [to, setTo] = useState<string[]>([]);
  const [prices, setPrices] = useState(true);
  const [availability, setAvailability] = useState(false);
  const [preview, setPreview] = useState<{ id: string; name: string; entries: Entry[] }[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get(`/api/admin/menu/copy?branchId=${branchId}`).then(async (r) => {
      if (r?.ok) setTargets((await r.json()).targets);
      else { setTargets([]); if (r) await reportApiError(r, 'Could not list your outlets'); }
    });
  }, [branchId]);

  async function run(look: boolean) {
    setBusy(true);
    try {
      const r = await send('/api/admin/menu/copy', { branchId, ...(chosen.length < categories.length ? { categoryIds: chosen } : {}), targets: to, prices, availability, preview: look });
      if (!r) return;
      if (!r.ok) { await reportApiError(r, look ? 'Could not check it' : 'Nothing was copied'); return; }
      const body = await r.json();
      if (look) { setPreview(body.targets); return; }
      toast.success(`Copied to ${plural(body.targets, 'outlet', 'outlets')}`, { description: 'Undo it in History, on the menu of each outlet.' });
      onClose();
      router.refresh();
    } finally { setBusy(false); }
  }

  const changes = preview?.reduce((n, t) => n + t.entries.length, 0) ?? 0;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Copy to other outlets</DialogTitle></DialogHeader>
        {preview ? (
          <div className="space-y-4">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setPreview(null)}><ArrowLeft className="size-4" /> Back</Button>
            {preview.map((t) => <section key={t.id} className="space-y-2"><h3 className="text-sm font-semibold">{t.name}</h3><ChangeList entries={t.entries} /></section>)}
            <Button type="button" className="w-full" disabled={busy || changes === 0} onClick={() => run(false)}>{busy ? 'Copying…' : changes === 0 ? 'Nothing to copy' : `Copy to ${plural(to.length, 'outlet', 'outlets')}`}</Button>
          </div>
        ) : targets === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Finding your outlets…</p>
        ) : targets.length === 0 ? (
          <p className="text-sm text-muted-foreground">You do not manage any other outlet or branch yet.</p>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">Dishes are matched by category and name. Missing ones are added with their sizes and add-ons, and the others are updated. Nothing is removed there.</p>
            <Checks label="What to copy" options={categories} value={chosen} onChange={setChosen} />
            <Checks label="Copy to" options={targets.map((t) => ({ id: t.id, name: `${t.restaurant}, ${t.name}`, note: t.managed ? 'Its menu is managed in Novaryq' : undefined }))} value={to} onChange={setTo} />
            <Choice label="Use the prices from here" hint={prices ? 'Dishes already there get these prices.' : 'Dishes already there keep their own prices. New dishes still get the price from here.'} value={prices} onChange={setPrices} />
            <Choice label="Copy what is available" hint={availability ? 'Dishes hidden here are hidden there too.' : 'Dishes already there stay as they are. New dishes are available.'} value={availability} onChange={setAvailability} />
            {to.length > 20 && <p role="alert" className="text-sm text-destructive">Choose at most 20 outlets at a time.</p>}
            <Button type="button" className="w-full" disabled={busy || chosen.length === 0 || to.length === 0 || to.length > 20} onClick={() => run(true)}>{busy ? 'Checking…' : 'See what will change'}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Choice({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
      <span className="text-sm">{label}<span className="block text-xs text-muted-foreground">{hint}</span></span>
      <Switch checked={value} onCheckedChange={(v) => onChange(!!v)} aria-label={label} />
    </label>
  );
}

interface Change { id: string; summary: string; who: string | null; createdAt: string }

function HistoryDialog({ branchId, onClose }: { branchId: string; onClose: () => void }) {
  const router = useRouter();
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [undo, setUndo] = useState<{ id: string; summary: string; entries: Entry[]; notes: string[]; editedCount: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get(`/api/admin/menu/history?branchId=${branchId}`).then(async (r) => {
      if (r?.ok) setChanges((await r.json()).changes);
      else { setChanges([]); if (r) await reportApiError(r, 'Could not load the history'); }
    });
  }, [branchId]);

  async function look(id: string) {
    setBusy(true);
    try {
      const r = await get(`/api/admin/menu/history/${id}?branchId=${branchId}`);
      if (!r) { toast.error('Network problem. Check your connection and try again.'); return; }
      if (!r.ok) { await reportApiError(r, 'Could not open it'); return; }
      setUndo({ id, ...(await r.json()) });
    } finally { setBusy(false); }
  }

  async function confirmUndo() {
    if (!undo) return;
    setBusy(true);
    try {
      const r = await send(`/api/admin/menu/history/${undo.id}`, { branchId, editedCount: undo.editedCount });
      if (!r) return;
      if (!r.ok) {
        const body = await reportApiError(r, 'Nothing was undone');
        if (body.reason === 'preview_changed') await look(undo.id);
        return;
      }
      toast.success('Undone', { description: 'This is in History too, so you can undo the undo.' });
      onClose();
      router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{undo ? 'Undo this change?' : 'History and undo'}</DialogTitle></DialogHeader>
        {undo ? (
          <div className="space-y-4">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setUndo(null)}><ArrowLeft className="size-4" /> Back</Button>
            <p className="text-sm"><b>{undo.summary}</b>. This is what undoing it does:</p>
            {undo.editedCount > 0 && <p role="alert" className="rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">{plural(undo.editedCount, 'dish or category was', 'dishes or categories were')} changed again after this. Undoing takes those later changes back too, where they touch the same details.</p>}
            {undo.notes.map((n) => <p key={n} className="text-sm text-muted-foreground">{n}</p>)}
            <ChangeList entries={undo.entries} />
            <Button type="button" className="w-full" disabled={busy || undo.entries.length === 0} onClick={confirmUndo}>{busy ? 'Undoing…' : undo.entries.length === 0 ? 'Nothing left to undo' : 'Undo'}</Button>
          </div>
        ) : changes === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading…</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Your last 20 bulk changes, kept for 30 days. Changes to a single dish are not listed.</p>
            {changes.length === 0 && <p className="rounded-lg border p-4 text-center text-sm text-muted-foreground">No bulk changes yet.</p>}
            <ul className="divide-y rounded-lg border empty:hidden">
              {changes.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 p-3">
                  <span className="min-w-0 break-words text-sm">{c.summary}<span className="block text-xs text-muted-foreground">{new Date(c.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}{c.who && `, ${c.who}`}</span></span>
                  <Button type="button" size="sm" variant="outline" disabled={busy} aria-label={`Undo: ${c.summary}`} onClick={() => look(c.id)}>Undo</Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
