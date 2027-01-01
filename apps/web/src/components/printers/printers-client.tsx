'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Printer as PrinterIcon, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { callFor } from '@/components/phone-orders/api';
import { Note } from '@/components/phone-orders/parts';
import { formatIst } from '@/lib/ist';
import { isConnected, onPlugged, thisDevice } from '@/lib/printer-client';
import { networkState, type PrinterRow, type PrinterState } from '@/lib/printers';
import { KIND, cannot } from './kinds';
import { PrinterDialog, type Opened } from './printer-dialog';

const TONE = { good: 'text-success', wait: 'text-muted-foreground', bad: 'text-destructive' };
const PAPER = { '58': '58 mm', '80': '80 mm', A4: 'A4' };
const JOB = { WAITING: 'waiting', SENT: 'printing', DONE: 'printed', FAILED: 'not printed' };
interface Data { branches: { id: string; name: string }[]; printers: PrinterRow[] }

/** Saved printers of one restaurant: the same screen for a restaurant admin and an admin assistant. */
export function PrintersClient({ restaurantId }: { restaurantId: string }) {
  const api = useMemo(() => callFor(restaurantId), [restaurantId]);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [plugged, setPlugged] = useState<Record<string, boolean>>({});
  const [opened, setOpened] = useState<Opened | null>(null);
  const [removing, setRemoving] = useState<PrinterRow | null>(null);
  const [busy, setBusy] = useState(false);
  const me = data ? thisDevice() : null;

  const load = useCallback(async () => {
    const r = await api<Data>('/api/admin/printers');
    if (!r.ok) return setError(r.error);
    const here = r.data.printers.filter((p) => (p.kind === 'USB' || p.kind === 'SERIAL') && p.deviceId === thisDevice());
    setPlugged(Object.fromEntries(await Promise.all(here.map(async (p) => [p.id, await isConnected(p)]))));
    setError(null);
    setData(r.data);
  }, [api]);
  useEffect(() => {
    void load();
    return onPlugged(() => void load());
  }, [load]);
  // Often while a network printer is being set up, seldom otherwise.
  const quick = !!opened;
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void load(); }, quick ? 4_000 : 30_000);
    return () => clearInterval(t);
  }, [load, quick]);

  if (!data) {
    return error ? (
      <Note tone="bad" role="alert" className="flex flex-wrap items-center justify-between gap-2">
        <span>The printers did not load. {error}</span>
        <Button type="button" variant="outline" className="h-11" onClick={() => void load()}>Try again</Button>
      </Note>
    ) : <p role="status" className="py-12 text-center text-muted-foreground">Loading printers…</p>;
  }
  if (!data.branches.length) return <EmptyState icon={PrinterIcon} title="No branch yet" description="Printers belong to a branch. Add a branch first." />;

  const stateOf = (p: PrinterRow): PrinterState => {
    if (p.kind === 'NETWORK') return networkState(p, Date.now());
    if (p.deviceId !== me) return { tone: 'wait', text: `Connected to another device: ${p.deviceName ?? 'unknown'}` };
    if (p.kind === 'SYSTEM') return { tone: 'good', text: 'Opens the print window on this device' };
    if (!plugged[p.id]) return { tone: 'bad', text: cannot(p.kind) ?? 'Not connected. Check its power and cable' };
    return p.lastProblem ? { tone: 'bad', text: p.lastProblem } : { tone: 'good', text: 'Connected to this device' };
  };

  async function newAddress(p: PrinterRow) {
    setBusy(true);
    const r = await api<{ token: string }>(`/api/admin/printers/${p.id}/address`, { body: {} });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    await load();
    setOpened({ step: 'test', printer: { ...p, lastSeenAt: null }, token: r.data.token });
  }
  async function remove(p: PrinterRow) {
    setBusy(true);
    const r = await api(`/api/admin/printers/${p.id}`, { method: 'DELETE' });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    setRemoving(null);
    toast.success(`${p.name} was removed.`);
    await load();
  }

  const add = <Button type="button" className="h-11" onClick={() => setOpened({ step: 'kind' })}><Plus aria-hidden /> Add printer</Button>;
  return (
    <div className="space-y-5">
      {error && <Note tone="bad" role="alert">The list could not be refreshed. {error}</Note>}
      {data.printers.length === 0 ? (
        <EmptyState
          icon={PrinterIcon} title="No printer saved yet" action={add}
          description="Save your kitchen or counter printer once. The KOT and Invoice buttons then print on it, and tickets can print by themselves. Until then those buttons open a page to print."
        />
      ) : <div className="flex justify-end">{add}</div>}

      {data.branches.map((b) => {
        const rows = data.printers.filter((p) => p.branchId === b.id);
        if (!rows.length) return null;
        return (
          <section key={b.id} aria-labelledby={`branch-${b.id}`} className="space-y-3">
            <h2 id={`branch-${b.id}`} className="font-semibold">{b.name}</h2>
            <ul className="grid gap-3 lg:grid-cols-2">
              {rows.map((p) => {
                const { icon: Icon, short } = KIND[p.kind];
                const state = stateOf(p);
                const here = p.kind === 'NETWORK' || p.deviceId === me;
                return (
                  <li key={p.id} className="space-y-3 rounded-xl border bg-card p-4">
                    <div className="flex items-start gap-3">
                      <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <h3 className="break-words font-semibold" translate="no">{p.name}</h3>
                        <p className={`text-sm font-medium ${TONE[state.tone]}`}>{state.text}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="muted">{short}</Badge>
                      <Badge variant="muted">{PAPER[p.paper]}</Badge>
                      {p.kitchen && <Badge variant="muted">Kitchen tickets{p.kitchenDefault ? ', first choice' : ''}</Badge>}
                      {p.bill && <Badge variant="muted">Bills{p.billDefault ? ', first choice' : ''}</Badge>}
                      {p.copies > 1 && <Badge variant="muted">{p.copies} copies</Badge>}
                      {p.autoPrint !== 'off' && <Badge>Prints {p.autoPrint === 'new' ? 'new' : 'accepted'} orders by itself</Badge>}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {p.lastTestAt ? `Last test: ${p.lastTestOk ? 'good' : 'failed'}, ${formatIst(new Date(p.lastTestAt))}.` : 'Not tested yet.'}
                      {p.kind !== 'SYSTEM' && p.lastSeenAt && ` ${p.kind === 'NETWORK' ? 'Last seen' : 'Last printed'}: ${formatIst(new Date(p.lastSeenAt))}.`}
                      {p.lastJob && ` Last ticket: ${p.lastJob.title}, ${JOB[p.lastJob.status]}.`}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {here && <Button type="button" variant="outline" className="h-11" aria-label={`Test ${p.name}`} onClick={() => setOpened({ step: 'test', printer: p })}><PrinterIcon aria-hidden /> Test</Button>}
                      <Button type="button" variant="outline" className="h-11" aria-label={`Edit ${p.name}`} onClick={() => setOpened({ step: 'details', printer: p, edit: true })}><Pencil aria-hidden /> Edit</Button>
                      {p.kind === 'NETWORK' && <Button type="button" variant="outline" className="h-11" disabled={busy} aria-label={`New address for ${p.name}`} onClick={() => newAddress(p)}><RefreshCw aria-hidden /> New address</Button>}
                      {(p.kind === 'USB' || p.kind === 'SERIAL') && here && !cannot(p.kind) && <Button type="button" variant="outline" className="h-11" aria-label={`Reconnect ${p.name}`} onClick={() => setOpened({ step: 'connect', printer: p })}><RefreshCw aria-hidden /> Reconnect</Button>}
                      {!here && !cannot(p.kind) && <Button type="button" variant="outline" className="h-11" aria-label={`Use on this device: ${p.name}`} onClick={() => setOpened({ step: 'connect', printer: p })}><RefreshCw aria-hidden /> Use on this device</Button>}
                      <Button type="button" variant="ghost" className="h-11 text-destructive" aria-label={`Remove ${p.name}`} onClick={() => setRemoving(p)}><Trash2 aria-hidden /> Remove</Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {opened && <PrinterDialog opened={opened} restaurantId={restaurantId} branches={data.branches} printers={data.printers} onChanged={load} onClose={() => { setOpened(null); void load(); }} />}
      <Dialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <DialogContent>
          <DialogTitle className="pr-8 text-lg font-semibold">Remove {removing?.name}?</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">Tickets waiting for it are deleted. The print buttons use another saved printer, or open a page to print. You can add it again later.</DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => setRemoving(null)}>Keep it</Button>
            <Button type="button" variant="destructive" className="h-11" disabled={busy} onClick={() => removing && remove(removing)}>Remove</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
