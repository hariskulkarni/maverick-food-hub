/** One number (or two) with its own save button, as on the website: each card saves by itself. */
import { useState, type ReactNode } from 'react';
import { Button, Card, Field, Txt } from '@/components/ui';
import { numberProblem } from '@/lib/fleet';
import { NUMBERS } from './parts';

export interface NumberSetting { key: string; label: string; value: number; min: number; max: number; whole?: boolean }

/** Give it a `key` of the saved values, so that it starts again from them after a save. */
export function NumberCard({ title, children, fields, busy, disabled, onSave, plain }: {
  title?: string; children?: ReactNode; fields: NumberSetting[]; busy?: boolean; disabled?: boolean; onSave: (values: Record<string, number>) => void; /** Inside another card. */ plain?: boolean;
}) {
  const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, String(f.value)])));
  const wrong = fields.map((f) => numberProblem(typed[f.key], f.min, f.max, f.whole));
  const changed = fields.filter((f) => Number(typed[f.key]) !== f.value);
  const body = (
    <>
      {title && <Txt v="heading" accessibilityRole="header">{title}</Txt>}
      {children}
      {fields.map((f, i) => <Field key={f.key} label={f.label} value={typed[f.key]} editable={!disabled} error={wrong[i]} hint={`${f.min} to ${f.max}`} onChangeText={(v) => setTyped((t) => ({ ...t, [f.key]: v }))} {...NUMBERS} />)}
      <Button kind="soft" title="Save" busy={busy} disabled={disabled || !changed.length || wrong.some(Boolean)} onPress={() => onSave(Object.fromEntries(changed.map((f) => [f.key, Number(typed[f.key])])))} />
    </>
  );
  return plain ? body : <Card>{body}</Card>;
}
