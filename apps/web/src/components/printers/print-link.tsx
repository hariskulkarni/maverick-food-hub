'use client';
import type { ReactNode } from 'react';
import { printOrderOn, plainPage, printerFor, usePrinters, type PrintableOrder, type Printers } from '@/hooks/use-printers';
import { Button } from '@/components/ui/button';
import type { Purpose } from '@/lib/printers';

/** Prints on the saved printer of the order's branch. Without one it opens the page to print, as before. */
export function PrintLink({ printers, order, purpose, size, children }: { printers: Printers; order: PrintableOrder; purpose: Purpose; size?: 'sm'; children: ReactNode }) {
  const p = printerFor(printers, order, purpose);
  return (
    <Button size={size} variant="outline" asChild>
      <a
        href={plainPage(order.id, purpose)} target="_blank" rel="noreferrer" title={p ? `Prints on ${p.name}` : undefined}
        onClick={(e) => {
          if (!p || e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          void printOrderOn(p, order, purpose);
        }}
      >{children}</a>
    </Button>
  );
}

/** The print buttons of one order's page; the invoice PDF has its own. */
export function OrderPrintLinks({ order }: { order: PrintableOrder }) {
  const printers = usePrinters();
  return (
    <>
      <PrintLink printers={printers} order={order} purpose="kitchen">KOT</PrintLink>
      {printerFor(printers, order, 'bill') && <PrintLink printers={printers} order={order} purpose="bill">Print bill</PrintLink>}
    </>
  );
}
