'use client';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { printOn, thisDevice } from '@/lib/printer-client';
import { choosePrinter, type PrinterRow, type Purpose } from '@/lib/printers';

export interface PrintableOrder { id: string; code: string; branchId: string }
export interface Printers { /** Null until the first answer. */ list: PrinterRow[] | null; deviceId: string | null }

/** The saved printers of every branch this person works for. Without an answer, printing works as it did before printers were saved. */
export function usePrinters(): Printers {
  const [state, setState] = useState<Printers>({ list: null, deviceId: null });
  useEffect(() => {
    let live = true;
    const load = async () => {
      const r = await fetch('/api/admin/printers/available', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (live) setState((s) => ({ list: r?.printers ?? s.list ?? [], deviceId: thisDevice() }));
    };
    void load();
    // Kitchen screens stay open for days.
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { live = false; clearInterval(timer); };
  }, []);
  return state;
}

const PAGE: Record<Purpose, { word: string; ticket: string; plain: string }> = {
  kitchen: { word: 'Ticket', ticket: 'kot', plain: 'kot' },
  bill: { word: 'Bill', ticket: 'bill', plain: 'invoice.pdf' },
};
/** What the print buttons always opened: works without a saved printer. */
export const plainPage = (orderId: string, purpose: Purpose) => `/api/admin/orders/${orderId}/${PAGE[purpose].plain}`;

const busy = new Set<string>();
/** Prints an order on a saved printer and says how it went. */
export async function printOrderOn(p: PrinterRow, o: PrintableOrder, purpose: Purpose, auto = false): Promise<void> {
  const { word, ticket } = PAGE[purpose];
  const key = `print-${p.id}-${o.id}-${purpose}`;
  if (busy.has(key)) return;
  busy.add(key);
  if (!auto) toast.loading(`Printing on ${p.name}…`, { id: key });
  try {
    await printOn(p, {
      title: `${word} ${o.code}`,
      autoOrder: auto ? o.id : undefined,
      html: async (self) => {
        const r = await fetch(`/api/admin/orders/${o.id}/${ticket}?paper=${p.paper}&copies=${p.copies}${self ? '' : '&print=0'}`).catch(() => null);
        if (!r) throw new Error('No connection. Check the internet and try again.');
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'The ticket did not open.');
        return r.text();
      },
    });
    if (!auto) toast.success(p.kind === 'NETWORK' ? `Sent to ${p.name}.` : p.kind === 'SYSTEM' ? 'Choose the printer in the print window.' : `Printed on ${p.name}.`, { id: key });
  } catch (e) {
    toast.error(`${word} for order ${o.code}: ${p.name} did not print. ${(e as Error).message}`, {
      id: key, duration: Infinity, closeButton: true,
      action: { label: 'Print another way', onClick: () => window.open(plainPage(o.id, purpose), '_blank', 'noreferrer') },
    });
  } finally { busy.delete(key); }
}

export const printerFor = ({ list, deviceId }: Printers, o: PrintableOrder, purpose: Purpose) => choosePrinter(list ?? [], o.branchId, purpose, deviceId);
