'use client';
import { Children, cloneElement, isValidElement, useId } from 'react';
import { Label } from '@/components/ui/label';

/** A label with its control (the first child), connected for screen readers; further children are hints. */
export function Field({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={`space-y-1.5 ${className}`}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</Label>
      {Children.map(children, (c, i) => (i === 0 && isValidElement<{ id?: string }>(c) ? cloneElement(c, { id }) : c))}
    </div>
  );
}
