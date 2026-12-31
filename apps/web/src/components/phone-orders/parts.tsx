import type { ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

export function VegMark({ veg }: { veg: boolean }) {
  return (
    <span className={cn('grid size-4 shrink-0 place-items-center rounded-sm border-[1.5px]', veg ? 'border-success' : 'border-destructive')}>
      <span className={cn('size-1.5 rounded-full', veg ? 'bg-success' : 'bg-destructive')} aria-hidden />
      <span className="sr-only">{veg ? 'Veg' : 'Non-veg'}</span>
    </span>
  );
}

export function Stepper({ name, quantity, onChange }: { name: string; quantity: number; onChange: (n: number) => void }) {
  const button = 'grid size-11 place-items-center rounded-full text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <div className="flex shrink-0 items-center rounded-full border border-primary/40 bg-background">
      <button type="button" className={button} onClick={() => onChange(quantity - 1)} aria-label={quantity > 1 ? `One less ${name}` : `Remove ${name}`}>
        <Minus className="size-4" aria-hidden />
      </button>
      <span className="min-w-6 text-center text-sm font-bold tabular-nums">{quantity}</span>
      <button type="button" className={button} onClick={() => onChange(quantity + 1)} aria-label={`One more ${name}`}>
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/** A native radio drawn as a large card. */
export function Choice({ name, checked, disabled, onSelect, children, className }: {
  name: string; checked: boolean; disabled?: boolean; onSelect: () => void; children: ReactNode; className?: string;
}) {
  return (
    <label
      className={cn(
        'flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
        checked ? 'border-primary bg-primary/5' : 'hover:bg-accent',
        disabled && 'cursor-not-allowed text-muted-foreground hover:bg-card',
        className,
      )}
    >
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} className="size-5 shrink-0 accent-[hsl(var(--primary))]" />
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

const TONE = {
  info: 'border-border bg-muted/50',
  good: 'border-success/40 bg-success/10',
  warn: 'border-warning/50 bg-warning/15',
  bad: 'border-destructive/40 bg-destructive/10',
};

/** A message box. Text stays in the normal ink colour so it is readable on every tone. */
export function Note({ tone = 'info', role, className, children }: { tone?: keyof typeof TONE; role?: 'alert' | 'status'; className?: string; children: ReactNode }) {
  return <div role={role} className={cn('rounded-xl border px-4 py-3 text-sm text-foreground', TONE[tone], className)}>{children}</div>;
}
