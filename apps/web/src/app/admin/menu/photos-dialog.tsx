'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FolderOpen, ImagePlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { reportApiError } from '@/lib/api-error';
import { matchPhoto } from '@/lib/photo-match';
import { send } from './bulk-dialogs';

type Dish = { id: string; name: string; categoryId: string; imageUrl?: string | null };
interface Photo { key: number; file: File; preview: string; itemId: string; guess?: Dish; url?: string; error?: string }
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PHOTOS = 500; // what the server takes in a day, and in one save
let lastKey = 0;

/** Files out of a drop, looking inside dropped folders. */
async function dropped(data: DataTransfer): Promise<File[]> {
  const walk = async (entry: FileSystemEntry): Promise<File[]> => {
    if (entry.isFile) return new Promise((ok) => (entry as FileSystemFileEntry).file((f) => ok([f]), () => ok([])));
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const out: File[] = [];
    // A folder is handed over in parts of up to 100.
    for (;;) {
      const part = await new Promise<FileSystemEntry[]>((ok) => reader.readEntries(ok, () => ok([])));
      if (part.length === 0) return out;
      for (const e of part) out.push(...(await walk(e)));
    }
  };
  const entries = [...data.items].flatMap((i) => i.webkitGetAsEntry() ?? []);
  return (await Promise.all(entries.map(walk))).flat();
}
const wait = (seconds: number) => new Promise((ok) => setTimeout(ok, seconds * 1000));

export function PhotosDialog({ branchId, categories, items, onClose }: { branchId: string; categories: { id: string; name: string }[]; items: Dish[]; onClose: () => void }) {
  const router = useRouter();
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [part, setPart] = useState(0);
  const busy = progress !== null;

  const made = useRef<string[]>([]);
  useEffect(() => () => made.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  function add(files: File[]) {
    const images = files.filter((f) => !f.name.startsWith('.'));
    const good = images.filter((f) => TYPES.includes(f.type) && f.size > 0 && f.size <= MAX_BYTES).slice(0, MAX_PHOTOS - photos.length);
    if (good.length < images.length) toast.warning(`${images.length - good.length} left out`, { description: 'Use JPG, PNG, WebP, GIF or AVIF photos of up to 8 MB, at most 500 at a time.' });
    setPhotos((p) => [...p, ...good.map((file) => {
      const preview = URL.createObjectURL(file);
      made.current.push(preview);
      const match = matchPhoto(file.name, items);
      return { key: ++lastKey, file, preview, itemId: match?.sure ? match.dish.id : '', guess: match?.dish };
    })]);
  }
  const set = (key: number, change: Partial<Photo>) => setPhotos((p) => p.map((x) => (x.key === key ? { ...x, ...change } : x)));

  const matched = photos.filter((p) => p.itemId);
  const guesses = photos.filter((p) => !p.itemId && p.guess);
  const twice = new Set(matched.filter((p, i) => matched.findIndex((q) => q.itemId === p.itemId) !== i).map((p) => p.itemId));
  const replacing = matched.filter((p) => items.find((i) => i.id === p.itemId)?.imageUrl).length;
  const groups = useMemo(() => categories.map((c) => ({ ...c, dishes: items.filter((i) => i.categoryId === c.id) })).filter((c) => c.dishes.length > 0), [categories, items]);

  /** Sends one photo, waiting when the server says it is getting too many. */
  async function upload(photo: Photo): Promise<{ url?: string; error?: string; stop?: boolean }> {
    for (;;) {
      const form = new FormData();
      form.append('file', photo.file);
      form.append('folder', 'menu-items');
      const r = await fetch('/api/admin/upload', { method: 'POST', body: form }).catch(() => null);
      if (!r) return { error: 'Network problem' };
      const body = await r.json().catch(() => ({}));
      if (r.ok && body.url) return { url: body.url };
      const seconds = Number(r.headers.get('Retry-After'));
      if (r.status === 429 && body.code !== 'upload/rate_limited' && seconds > 0) {
        setProgress(`Waiting ${seconds} seconds, then going on…`);
        await wait(seconds);
        continue;
      }
      return { error: body.error || 'Could not upload', stop: r.status === 429 || r.status === 401 || r.status === 403 };
    }
  }

  async function start() {
    const done: Photo[] = [];
    const queue = photos.filter((p) => p.itemId);
    try {
      for (const [i, photo] of queue.entries()) {
        setPart(i / queue.length);
        setProgress(`Uploading ${i + 1} of ${queue.length}`);
        const result = photo.url ? { url: photo.url } : await upload(photo);
        set(photo.key, { url: result.url, error: result.error });
        if (result.url) done.push({ ...photo, url: result.url });
        if ('stop' in result && result.stop) { toast.error('Stopped', { description: result.error }); break; }
      }
      if (done.length === 0) return;
      setProgress('Saving…');
      const r = await send('/api/admin/menu/photos', { branchId, photos: done.map((p) => ({ itemId: p.itemId, url: p.url })) });
      if (!r) return;
      if (!r.ok) { await reportApiError(r, 'The photos were not saved'); return; }
      toast.success(`Saved ${done.length} ${done.length === 1 ? 'photo' : 'photos'}`);
      router.refresh();
      const saved = new Set(done.map((p) => p.key));
      if (saved.size === photos.length) onClose();
      else setPhotos((p) => p.filter((x) => !saved.has(x.key)));
    } finally { setProgress(null); }
  }

  return (
    <Dialog open onOpenChange={(o) => {
      if (o || busy) return;
      if (photos.length > 0 && !confirm('Close without saving these photos?')) return;
      onClose();
    }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Add many photos</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Name each photo after its dish, for example Paneer Tikka.jpg, and we match them for you. Check the matches, then save.</p>
          <div onDragOver={(e) => e.preventDefault()} onDrop={async (e) => { e.preventDefault(); if (!busy) add(await dropped(e.dataTransfer)); }}
            className="flex flex-wrap items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4">
            <Button type="button" variant="outline" disabled={busy} onClick={() => filesRef.current?.click()}><ImagePlus className="size-4" /> Choose photos</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => folderRef.current?.click()}><FolderOpen className="size-4" /> Choose a folder</Button>
            <span className="hidden w-full text-center text-xs text-muted-foreground sm:block">or drop photos or a folder here</span>
            <input ref={filesRef} type="file" multiple accept={TYPES.join(',')} aria-label="Choose photos" className="hidden" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} />
            <input ref={folderRef} type="file" multiple aria-label="Choose a folder" className="hidden" {...{ webkitdirectory: '' }} onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} />
          </div>
          {photos.length > 0 && (
            <>
              <p role="status" className="text-sm">
                <b>{matched.length}</b> matched, <b>{photos.length - matched.length}</b> without a dish.{replacing > 0 && ` ${replacing} will replace a photo you have now.`}
              </p>
              {guesses.length > 1 && (
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setPhotos((x) => x.map((p) => (p.itemId || !p.guess ? p : { ...p, itemId: p.guess.id })))}>Yes to all {guesses.length} suggestions</Button>
              )}
              <ul className="space-y-2">
                {/* Unmatched ones first: they need a choice. */}
                {[...photos.filter((p) => !p.itemId), ...matched].map((p) => (
                  <li key={p.key} className={`flex items-center gap-3 rounded-lg border p-2 ${p.error || twice.has(p.itemId) ? 'border-destructive' : !p.itemId ? 'border-warning/50' : ''}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={encodeURI(p.preview)} alt="" className="size-14 shrink-0 rounded-md object-cover" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="truncate text-xs text-muted-foreground" translate="no">{p.file.name}</div>
                      {/* A native list: with hundreds of dishes, phones scroll it better. */}
                      <select aria-label={`Dish for ${p.file.name}`} disabled={busy} value={p.itemId} onChange={(e) => set(p.key, { itemId: e.target.value })} className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm">
                        <option value="">No dish, leave out</option>
                        {groups.map((g) => <optgroup key={g.id} label={g.name}>{g.dishes.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>)}
                      </select>
                      {!p.itemId && p.guess && (
                        <Button type="button" size="sm" variant="outline" className="h-auto min-h-9 max-w-full whitespace-normal text-left" disabled={busy} onClick={() => set(p.key, { itemId: p.guess!.id })}><span>Is it <span translate="no">{p.guess.name}</span>? Yes</span></Button>
                      )}
                      {twice.has(p.itemId) && <p className="text-xs text-destructive">Two photos have this dish. Keep one.</p>}
                      {p.error && <p className="text-xs text-destructive">{p.error}</p>}
                    </div>
                    <Button type="button" size="icon" variant="ghost" disabled={busy} aria-label={`Remove ${p.file.name}`} onClick={() => setPhotos((x) => x.filter((y) => y.key !== p.key))}><X className="size-4" /></Button>
                  </li>
                ))}
              </ul>
              {busy && (
                <div className="space-y-1">
                  <p role="status" className="text-sm">{progress} Keep this page open.</p>
                  <progress className="h-2 w-full accent-primary" aria-label="Upload progress" value={part} max={1} />
                </div>
              )}
              <Button type="button" className="w-full" disabled={busy || matched.length === 0 || twice.size > 0} onClick={start}>
                {busy ? 'Please wait…' : `${photos.some((p) => p.error) ? 'Try again: save' : 'Save'} ${matched.length} ${matched.length === 1 ? 'photo' : 'photos'}`}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
