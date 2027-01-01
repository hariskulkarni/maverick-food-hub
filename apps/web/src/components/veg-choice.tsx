'use client';
import { saysNonVeg } from '@/lib/veg-mark';

/** Two buttons instead of a switch: a switch that starts on "veg" puts a green mark on food nobody looked at. */
export function VegChoice({ value, onChange, label, name, className = '' }: {
  /** null: not chosen yet. */
  value: boolean | null; onChange: (veg: boolean) => void; label: string;
  /** Of the dish, for the warning. */
  name?: string; className?: string;
}) {
  return (
    <div className={className}>
      <div role="group" aria-label={label} className="flex gap-1">
        {([[true, 'Veg'], [false, 'Non-veg']] as const).map(([v, l]) => (
          <button key={l} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
            className={`h-10 flex-1 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium ${value === v ? (v ? 'border-success bg-success/10 text-success' : 'border-destructive bg-destructive/10 text-destructive') : 'text-muted-foreground hover:bg-accent'}`}>
            {l}
          </button>
        ))}
      </div>
      {value === true && saysNonVeg(name) && <p role="alert" className="mt-1 text-xs text-destructive">The name says meat, fish or egg. Egg counts as non-veg.</p>}
    </div>
  );
}

/** Asks before dishes with meat, fish or egg in the name get the green mark. True when there are none, or the person is sure. */
export function sureAboutVeg(dishes: { name: string; isVeg?: boolean | null }[]): boolean {
  const odd = dishes.filter((d) => d.isVeg && saysNonVeg(d.name)).map((d) => d.name.trim());
  if (odd.length === 0) return true;
  const names = odd.slice(0, 5).join(', ') + (odd.length > 5 ? ', …' : '');
  return confirm(`Marked veg, but the name says meat, fish or egg: ${names}. Customers who eat only vegetarian food trust this mark. Save it as veg anyway?`);
}
