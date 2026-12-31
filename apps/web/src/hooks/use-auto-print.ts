'use client';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { printOrderOn, printerFor, type PrintableOrder, type Printers } from '@/hooks/use-printers';
import { printTicketHtml } from '@/lib/print-ticket';
import { READY_TO_PRINT, autoPrinters, dueFor, type AutoPrint, type PrinterRow } from '@/lib/printers';

// On this device only: every open kitchen screen would print otherwise.
const MODE_KEY = 'kot-auto-print';
const DONE_KEY = 'kot-auto-printed';

function readDone(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(DONE_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}
function markDone(ids: string[]) {
  window.localStorage.setItem(DONE_KEY, JSON.stringify([...readDone(), ...ids].slice(-600)));
}

async function print(o: { id: string; code: string }) {
  try {
    const r = await fetch(`/api/admin/orders/${o.id}/kot`);
    if (!r.ok) throw new Error(String(r.status));
    printTicketHtml(await r.text());
  } catch {
    toast.error(`The ticket for order ${o.code} did not open. Tap KOT on the order to print it.`, { duration: Infinity });
  }
}

type BoardOrder = PrintableOrder & { status: string; placedAt: string | Date; acceptedAt?: string | Date | null };

/**
 * Prints each order once, as it arrives or is accepted. Saved printers with automatic printing come first;
 * for a branch without one, the choice made on this screen (`mode`) applies.
 */
export function useAutoPrint(orders: BoardOrder[], printers: Printers): { mode: AutoPrint; setMode: (next: AutoPrint) => void; saved: PrinterRow[] } {
  const [mode, setModeState] = useState<AutoPrint>('off');
  const { list, deviceId } = printers;
  const saved = useMemo(() => (list ?? []).filter((p) => autoPrinters([p], p.branchId, deviceId).length), [list, deviceId]);

  useEffect(() => {
    try {
      const m = window.localStorage.getItem(MODE_KEY);
      if (m === 'new' || m === 'accept') setModeState(m);
    } catch { /* storage may be disabled: stays off */ }
  }, []);

  useEffect(() => {
    if (!list || (mode === 'off' && saved.length === 0)) return;
    const done = new Set(readDone());
    const now = Date.now();
    const due: { key: string; run: () => void }[] = [];
    for (const o of orders) {
      const auto = saved.filter((p) => p.branchId === o.branchId);
      for (const p of auto) if (dueFor(p, o, now)) due.push({ key: `${p.id}:${o.id}`, run: () => void printOrderOn(p, o, 'kitchen', true) });
      if (!auto.length && mode !== 'off' && READY_TO_PRINT[mode].includes(o.status)) {
        const p = printerFor({ list, deviceId }, o, 'kitchen');
        due.push({ key: o.id, run: () => void (p ? printOrderOn(p, o, 'kitchen', true) : print(o)) });
      }
    }
    const next = due.filter((d) => !done.has(d.key));
    if (next.length === 0) return;
    // Without storage nothing remembers what was printed, and every update would print again.
    try { markDone(next.map((d) => d.key)); } catch { return; }
    next.forEach((d) => d.run());
  }, [mode, orders, list, deviceId, saved]);

  const setMode = (next: AutoPrint) => {
    try {
      window.localStorage.setItem(MODE_KEY, next);
      // Orders already on the board are being cooked: start with the next one.
      if (next !== 'off') markDone(orders.filter((o) => READY_TO_PRINT[next].includes(o.status)).map((o) => o.id));
      setModeState(next);
    } catch {
      toast.error('This browser does not let the page remember settings, so auto-print cannot be used here.');
    }
  };
  return { mode, setMode, saved };
}
