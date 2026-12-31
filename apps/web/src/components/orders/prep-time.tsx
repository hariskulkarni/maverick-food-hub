'use client';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { reportApiError } from '@/lib/api-error';
import { clockTime, isBeforeCooking, isCooking, PREP_CHOICES, timerText } from '@/lib/prep-time';
import { cn } from '@/lib/utils';

/** Shown beside the button that starts cooking. Filled in already, so accepting stays one tap. */
export function PrepMinutes({ order, value, onChange }: { order: any; value?: number; onChange: (minutes: number) => void }) {
  if (!isBeforeCooking(order) || !order.suggestedPrepMin) return null;
  return (
    <label className="flex w-full items-center gap-2 text-sm">
      Food ready in
      <select
        value={value ?? order.suggestedPrepMin}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 rounded-md border bg-card px-2 font-medium"
      >
        {PREP_CHOICES.map((m) => <option key={m} value={m}>{m} min</option>)}
      </select>
    </label>
  );
}

/** While the food is cooking: the time the customer sees, and more minutes when the kitchen needs them. */
export function PrepExtend({ order, now, onSaved }: { order: any; now: number; onSaved: (estimatedReadyAt: string) => void }) {
  const [busy, setBusy] = useState(false);
  if (!isCooking(order)) return null;
  const due: string | null = order.estimatedReadyAt ?? null;
  const late = !!due && new Date(due).getTime() <= now;

  async function add(addMinutes: number) {
    setBusy(true);
    try {
      const r = await fetch(`/api/admin/orders/${order.id}/prep-time`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ addMinutes }),
      });
      if (!r.ok) { await reportApiError(r, 'Could not change the time'); return; }
      const { estimatedReadyAt } = await r.json();
      onSaved(estimatedReadyAt);
      toast.success(`Order ${order.code}: the customer now sees ${clockTime(estimatedReadyAt)}`);
    } catch {
      toast.error('Could not change the time. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-2 text-sm">
      <span className={cn(late && 'font-medium text-destructive')}>
        {!due ? 'No ready time set' : late ? `Was due ${clockTime(due)}. Need more time?` : `Ready by ${clockTime(due)}`}
      </span>
      {[5, 10].map((m) => (
        <Button key={m} type="button" size="sm" variant="outline" className="h-11" disabled={busy} aria-label={`Add ${m} minutes to order ${order.code}`} onClick={() => add(m)}>
          +{m} min
        </Button>
      ))}
    </div>
  );
}

/** The customer's live timer. Hidden from screen readers, which get the ready time once instead of every second. */
export function PrepTimer({ readyAt, onDone }: { readyAt: string | Date; onDone: () => void }) {
  const due = new Date(readyAt).getTime();
  const [left, setLeft] = useState(() => due - Date.now());
  const done = left <= 0;
  useEffect(() => {
    const tick = () => setLeft(due - Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [due]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the timer runs out
  useEffect(() => { if (done) onDone(); }, [done]);
  return (
    <div aria-hidden className="mt-1 flex items-baseline gap-2">
      <span className="text-4xl font-bold tabular-nums text-primary">{timerText(left)}</span>
      <span className="text-sm text-muted-foreground">left</span>
    </div>
  );
}
