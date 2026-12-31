'use client';
import { useId } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

export function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

export function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <Card className="rounded-xl"><CardContent className="space-y-5 p-4 sm:p-5">
      <div><h2 className="font-semibold">{title}</h2><Hint>{hint}</Hint></div>
      {children}
    </CardContent></Card>
  );
}

export function SwitchRow({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-sm font-medium">{label}</label>
        {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={on} onCheckedChange={onChange} aria-describedby={hint ? `${id}-hint` : undefined} />
    </div>
  );
}

export function Choices<T extends string | number>({ label, hint, options, text, value, onChange }: {
  label: string; hint?: string; options: readonly T[]; text: (o: T) => string; value: T; onChange: (o: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o} className={cn(
            'inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border px-3.5 text-sm font-medium focus-within:ring-2 focus-within:ring-ring',
            o === value ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent',
          )}>
            {/* onClick as well: tapping the chosen sound plays it again. */}
            <input type="radio" name={name} checked={o === value} onChange={() => onChange(o)} onClick={() => { if (o === value) onChange(o); }} className="sr-only" />
            {text(o)}
          </label>
        ))}
      </div>
      {hint && <Hint>{hint}</Hint>}
    </fieldset>
  );
}
