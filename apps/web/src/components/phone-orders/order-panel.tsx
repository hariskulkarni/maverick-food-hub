'use client';
import { useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { exactMoney } from '@/lib/checkout-helpers';
import { cn } from '@/lib/utils';
import type { DraftLine } from './draft';
import { Note, Stepper } from './parts';
import type { QuoteState } from './use-quote';

/** The dishes so far with quantities and notes, and the price. */
export function OrderPanel({ lines, notes, quote, onQuantity, onNote, onNotes }: {
  lines: DraftLine[];
  /** For the whole order. */
  notes: string;
  quote: QuoteState;
  onQuantity: (key: string, n: number) => void;
  onNote: (key: string, notes: string) => void;
  onNotes: (notes: string) => void;
}) {
  if (!lines.length) return <p className="rounded-xl border border-dashed bg-muted/30 p-6 text-center text-sm text-muted-foreground">No dishes yet. Tap a dish to add it.</p>;
  return (
    <div className="space-y-4">
      <ul className="divide-y">
        {lines.map((l) => <Line key={l.key} line={l} onQuantity={onQuantity} onNote={onNote} />)}
      </ul>
      <Input aria-label="Note for the whole order" placeholder="Note for the whole order" maxLength={500} value={notes} onChange={(e) => onNotes(e.target.value)} className="h-11 text-base" />
      <Totals quote={quote} />
    </div>
  );
}

function Line({ line, onQuantity, onNote }: { line: DraftLine; onQuantity: (key: string, n: number) => void; onNote: (key: string, notes: string) => void }) {
  const [noting, setNoting] = useState(!!line.notes);
  return (
    <li className="space-y-2 py-3 first:pt-0">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="break-words text-sm font-medium" translate="no">{line.name}</div>
          {line.options && <div className="break-words text-xs text-muted-foreground">{line.options}</div>}
          <div className="text-xs tabular-nums text-muted-foreground">{exactMoney(line.unitPrice * line.quantity)}</div>
        </div>
        <Stepper name={line.name} quantity={line.quantity} onChange={(n) => onQuantity(line.key, n)} />
      </div>
      {noting ? (
        <Input
          autoFocus={!line.notes}
          aria-label={`Note for ${line.name}`}
          placeholder="Less spicy, no onion"
          maxLength={200}
          value={line.notes}
          onChange={(e) => onNote(line.key, e.target.value)}
          onBlur={() => { if (!line.notes.trim()) setNoting(false); }}
          className="h-11 text-base"
        />
      ) : (
        <button type="button" onClick={() => setNoting(true)} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary hover:underline">
          <MessageSquarePlus className="size-4" aria-hidden /> Add a note<span className="sr-only"> for {line.name}</span>
        </button>
      )}
    </li>
  );
}

export function Totals({ quote: s }: { quote: QuoteState }) {
  if (s.error) {
    return (
      <Note tone="bad" role="alert" className="space-y-2">
        <p>Could not work out the price. {s.error}</p>
        <Button type="button" variant="outline" className="h-11" onClick={s.retry}>Try again</Button>
      </Note>
    );
  }
  const q = s.quote;
  if (!q) return s.updating ? <p role="status" className="text-sm text-muted-foreground">Working out the price…</p> : null;
  const rows: [string, number][] = [['Dishes', q.subtotal], ['Discount', -q.discount], ['Delivery', q.delivery], ['Packing', q.packing], ['Tax', q.tax]];
  return (
    <div aria-busy={s.updating} className="space-y-3">
      <dl className={cn('space-y-1 text-sm tabular-nums', s.updating && 'opacity-60')}>
        {rows.filter(([label, n]) => n !== 0 || label === 'Dishes').map(([label, n]) => (
          <div key={label} className="flex justify-between"><dt className="text-muted-foreground">{label}</dt><dd>{exactMoney(n)}</dd></div>
        ))}
        <div className="flex justify-between border-t pt-2 text-lg font-bold"><dt>Total</dt><dd>{exactMoney(q.total)}</dd></div>
      </dl>
      {!s.updating && <Problems quote={s} />}
    </div>
  );
}

/** Why the order cannot be placed as it is. */
export function Problems({ quote: { quote: q } }: { quote: QuoteState }) {
  if (!q || (!q.problems.length && q.minOrderShort <= 0)) return null;
  return (
    <Note tone="warn" role="status">
      <ul className="space-y-1">
        {q.minOrderShort > 0 && <li>Add {exactMoney(q.minOrderShort)} more to reach the minimum order for this area.</li>}
        {q.problems.map((p) => <li key={p}>{p}</li>)}
      </ul>
    </Note>
  );
}
