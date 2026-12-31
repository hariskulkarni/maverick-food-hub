'use client';
import { useCallback, useEffect, useState } from 'react';
import { Camera, Copy, Download, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { BUG_AREA_LABEL, BUG_AREAS, BUG_STATUS_LABEL, BUG_STATUSES, type BugArea, type BugStatus } from '@/lib/bug-report';
import { formatIst } from '@/lib/ist';
import { ROLE_LABEL } from '@/server/permissions';

interface Row {
  id: string; status: BugStatus; area: BugArea; role: string | null; path: string; message: string; fingerprint: string;
  hasPicture: boolean; release: string | null; createdAt: string; alike: number;
}
interface Detail extends Omit<Row, 'alike'> {
  contact: string | null; notes: string | null; userId: string | null; userName: string | null; restaurantName: string | null; markdown: string;
  context: {
    device?: string | null; screen?: string | null; online?: boolean | null; pictureNote?: string | null;
    errors: { at?: string | null; message: string; stack?: string | null }[];
    requests: { at?: string | null; method: string; path: string; status: number; requestId?: string | null }[];
    pages: { at?: string | null; path: string }[];
  };
  serverErrors: { matchedBy: string; lastSeenAt: string; method: string | null; route: string | null; statusCode: number | null; message: string; stack: string | null }[];
}

const SELECT = 'h-10 rounded-md border bg-background px-2 text-sm';
const TONE: Record<BugStatus, 'destructive' | 'warning' | 'success' | 'muted'> = { NEW: 'destructive', IN_PROGRESS: 'warning', FIXED: 'success', CLOSED: 'muted' };
const roleName = (r: string | null) => (r ? ROLE_LABEL[r as keyof typeof ROLE_LABEL] ?? r : 'Not signed in');
const time = (iso?: string | null) => (iso ? formatIst(new Date(iso)) : '');

async function get<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(body?.error ?? 'Something went wrong. Please try again.');
  return body as T;
}

export function BugsClient() {
  const [filters, setFilters] = useState({ status: 'NEW', area: '', role: '', fingerprint: '' });
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Partial<Record<BugStatus, number>>>({});
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const load = useCallback(async (before?: string, live: () => boolean = () => true) => {
    setLoading(true);
    try {
      const d = await get<{ rows: Row[]; counts: Partial<Record<BugStatus, number>>; more: boolean }>(`/api/platform/bugs?${query}${before ? `&before=${encodeURIComponent(before)}` : ''}`);
      if (!live()) return;
      setRows((old) => (before ? [...old, ...d.rows] : d.rows));
      setCounts(d.counts); setMore(d.more); setError(null);
    } catch (e) {
      if (live()) setError((e as Error).message);
    } finally {
      if (live()) setLoading(false);
    }
  }, [query]);
  useEffect(() => {
    let on = true;
    void load(undefined, () => on);
    return () => { on = false; };
  }, [load]);

  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement>) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Card>
      <CardContent className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <select className={SELECT} aria-label="Status" value={filters.status} onChange={set('status')}>
            <option value="">All statuses</option>
            {BUG_STATUSES.map((s) => <option key={s} value={s}>{BUG_STATUS_LABEL[s]} ({counts[s] ?? 0})</option>)}
          </select>
          <select className={SELECT} aria-label="Area" value={filters.area} onChange={set('area')}>
            <option value="">All areas</option>
            {BUG_AREAS.map((a) => <option key={a} value={a}>{BUG_AREA_LABEL[a]}</option>)}
          </select>
          <select className={SELECT} aria-label="Role" value={filters.role} onChange={set('role')}>
            <option value="">All roles</option>
            {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {filters.fingerprint && <Button variant="secondary" size="sm" onClick={() => setFilters((f) => ({ ...f, fingerprint: '' }))}>Same problem only. Show all</Button>}
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => void load()} disabled={loading}>{loading ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />} Refresh</Button>
          {rows.length > 0 && <Button variant="outline" size="sm" asChild><a href={`/api/platform/bugs/export?${query}`}><Download aria-hidden /> Download zip</a></Button>}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!loading && !error && rows.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No reports match.</p>}
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3 py-3">
              <button type="button" className="min-w-0 flex-1 rounded text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setOpen(r.id)}>
                <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <Badge variant={TONE[r.status]}>{BUG_STATUS_LABEL[r.status]}</Badge>
                  {BUG_AREA_LABEL[r.area]} · {roleName(r.role)} · {time(r.createdAt)}
                  {r.hasPicture && <Camera className="size-3.5" aria-label="Has a picture" />}
                </span>
                <span className="mt-1 line-clamp-2 block break-words text-sm font-medium">{r.message}</span>
                <span className="block break-all font-mono text-xs text-muted-foreground">{r.path}</span>
              </button>
              {r.alike > 1 && !filters.fingerprint && (
                <Button variant="ghost" size="sm" className="shrink-0" onClick={() => setFilters({ status: '', area: '', role: '', fingerprint: r.fingerprint })}>{r.alike} alike</Button>
              )}
            </li>
          ))}
        </ul>
        {more && <Button variant="outline" className="w-full" disabled={loading} onClick={() => void load(rows.at(-1)!.createdAt)}>Show older reports</Button>}
      </CardContent>
      {open && <BugDialog id={open} onClose={() => setOpen(null)} onSaved={() => void load()} />}
    </Card>
  );
}

function BugDialog({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<BugStatus>('NEW');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let on = true;
    get<Detail>(`/api/platform/bugs/${id}`).then(
      (r) => { if (on) { setD(r); setStatus(r.status); setNotes(r.notes ?? ''); } },
      (e: Error) => { if (on) setError(e.message); },
    );
    return () => { on = false; };
  }, [id]);

  async function save() {
    setSaving(true);
    try {
      await get(`/api/platform/bugs/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, notes }) });
      toast.success('Saved');
      onSaved();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(d!.markdown);
      toast.success('Copied. Paste it into Claude, and add the picture if you need it.');
    } catch {
      toast.error('Could not copy. Use Download instead.');
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="md:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Bug report</DialogTitle>
          <DialogDescription>{d ? `${BUG_AREA_LABEL[d.area]} · ${roleName(d.role)} · ${time(d.createdAt)}` : 'Loading'}</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {d && (
          <div className="min-w-0 space-y-4 text-sm">
            <p className="whitespace-pre-wrap break-words font-medium">{d.message}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={copy}><Copy aria-hidden /> Copy for Claude</Button>
              <Button size="sm" variant="outline" asChild><a href={`/api/platform/bugs/export?id=${id}`}><Download aria-hidden /> Download</a></Button>
            </div>
            {d.hasPicture
              // eslint-disable-next-line @next/next/no-img-element
              ? <a href={`/api/platform/bugs/${id}/screenshot`} target="_blank" rel="noreferrer" className="mt-3 block"><img src={`/api/platform/bugs/${id}/screenshot`} alt="Sent with the report. Opens in full size." className="max-h-80 rounded-md border" /></a>
              : <p className="text-muted-foreground">No picture. {d.context.pictureNote}</p>}
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              <Fact name="Page" value={d.path} />
              <Fact name="Person" value={d.userName ?? d.userId} />
              <Fact name="Contact" value={d.contact} />
              <Fact name="Restaurant" value={d.restaurantName} />
              <Fact name="Version" value={d.release} />
              <Fact name="Screen" value={[d.context.screen, d.context.online === false ? 'offline' : null].filter(Boolean).join(', ')} />
              <Fact name="Device" value={d.context.device} />
            </dl>
            <Lines title="Browser or app errors" rows={d.context.errors.map((e) => `${time(e.at)}  ${e.message}${e.stack ? `\n${e.stack}` : ''}`)} />
            <Lines title="Failed requests" rows={d.context.requests.map((r) => `${time(r.at)}  ${r.method} ${r.path}  ${r.status || 'no answer'}${r.requestId ? `  ${r.requestId}` : ''}`)} />
            <Lines title="Matching server errors" rows={d.serverErrors.map((e) => `${time(e.lastSeenAt)}  ${e.method ?? ''} ${e.route ?? ''} ${e.statusCode ?? ''}  (${e.matchedBy})\n${e.message}${e.stack ? `\n${e.stack}` : ''}`)} />
            <Lines title="Pages opened before" rows={d.context.pages.map((p) => `${time(p.at)}  ${p.path}`)} />
            <div className="space-y-1.5">
              <Label htmlFor="bug-status">Status</Label>
              <select id="bug-status" className={`${SELECT} block w-full`} value={status} onChange={(e) => setStatus(e.target.value as BugStatus)}>
                {BUG_STATUSES.map((s) => <option key={s} value={s}>{BUG_STATUS_LABEL[s]}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bug-notes">Notes (only super admins and Claude see these)</Label>
              <Textarea id="bug-notes" rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <Button onClick={save} disabled={saving} className="w-full">{saving && <Loader2 className="animate-spin" aria-hidden />} Save</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const Fact = ({ name, value }: { name: string; value?: string | null }) => (value ? <div className="min-w-0"><dt className="text-xs text-muted-foreground">{name}</dt><dd className="break-words">{value}</dd></div> : null);

function Lines({ title, rows }: { title: string; rows: string[] }) {
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      {rows.length ? <pre tabIndex={0} aria-label={title} className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 font-mono text-[11px]">{rows.join('\n')}</pre> : <p className="text-muted-foreground">None recorded.</p>}
    </section>
  );
}
