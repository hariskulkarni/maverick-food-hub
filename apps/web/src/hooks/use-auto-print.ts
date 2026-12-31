'use client';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { printTicketHtml } from '@/lib/print-ticket';

export type AutoPrint = 'off' | 'new' | 'accept';

// On this device only: every open kitchen screen would print otherwise.
const MODE_KEY = 'kot-auto-print';
const DONE_KEY = 'kot-auto-printed';
/** PREPARING too: an order can be accepted and started between two updates. */
const READY_TO_PRINT = { new: ['RECEIVED', 'ACCEPTED', 'PREPARING'], accept: ['ACCEPTED', 'PREPARING'] };

function readDone(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(DONE_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}
function markDone(ids: string[]) {
  window.localStorage.setItem(DONE_KEY, JSON.stringify([...readDone(), ...ids].slice(-300)));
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

/** Opens the print window for each order once, as it arrives or is accepted, on the screen where it is turned on. */
export function useAutoPrint(orders: { id: string; code: string; status: string }[]): [AutoPrint, (next: AutoPrint) => void] {
  const [mode, setModeState] = useState<AutoPrint>('off');

  useEffect(() => {
    try {
      const m = window.localStorage.getItem(MODE_KEY);
      if (m === 'new' || m === 'accept') setModeState(m);
    } catch { /* storage may be disabled: stays off */ }
  }, []);

  useEffect(() => {
    if (mode === 'off') return;
    const done = new Set(readDone());
    const due = orders.filter((o) => READY_TO_PRINT[mode].includes(o.status) && !done.has(o.id));
    if (due.length === 0) return;
    markDone(due.map((o) => o.id));
    due.forEach((o) => void print(o));
  }, [mode, orders]);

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
  return [mode, setMode];
}
