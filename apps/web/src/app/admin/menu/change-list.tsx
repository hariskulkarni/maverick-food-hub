'use client';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { Entry } from '@/server/menu-history';

export interface Problem { row?: number; category: string; name: string; reasons: string[] }
type Group = Entry['kind'] | 'unchanged' | 'left' | 'problem';
interface Line { group: Group; name: string; category: string; notes?: string[]; entry?: Entry; row?: number; why?: Entry['why'] }
const WHY: Record<NonNullable<Entry['why']>, string> = {
  id: 'Found by its ID', name: 'Same name in this category', only: 'The only dish with this name', chosen: 'Your choice', new: 'Not on your menu yet',
};

const GROUPS: [Group, string, 'success' | 'default' | 'warning' | 'destructive' | 'muted'][] = [
  ['problem', 'Problems', 'destructive'], ['new', 'New', 'success'], ['changed', 'Changed', 'default'], ['off', 'Switched off', 'warning'],
  ['removed', 'Removed', 'destructive'], ['left', 'Left out', 'muted'], ['unchanged', 'Unchanged', 'muted'],
];
const PAGE = 50;

/** What a bulk action would do: a count for each kind of change, which also filters the list, and old and new values. */
export function ChangeList({ entries, problems = [], left = [], unchanged = [] }: {
  entries: Entry[]; problems?: Problem[]; left?: Problem[]; unchanged?: { category: string; name: string; row?: number; why?: Entry['why'] }[];
}) {
  const [group, setGroup] = useState<Group | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const noted = (g: Group, list: Problem[]): Line[] => list.map((p) => ({ group: g, name: p.name || '(no name)', category: p.category, notes: [...(p.row ? [`Row ${p.row}`] : []), ...p.reasons] }));
  const lines: Line[] = [
    ...noted('problem', problems),
    ...entries.map((e) => ({ group: e.kind, name: e.name, category: e.type === 'category' ? 'Category' : e.category, entry: e, row: e.row, why: e.why })),
    ...noted('left', left),
    ...unchanged.map((u) => ({ group: 'unchanged' as const, ...u })),
  ];
  const count = (g: Group) => lines.filter((l) => l.group === g).length;
  const has = GROUPS.filter(([g]) => count(g) > 0);
  // Without a filter, show what needs a look. Unchanged dishes are only counted.
  const shown = lines.filter((l) => (group && count(group) > 0 ? l.group === group : l.group !== 'unchanged'));

  return (
    <div className="space-y-2">
      <p role="status" className="sr-only">{has.map(([g, label]) => `${label}: ${count(g)}`).join(', ') || 'Nothing to change'}</p>
      <div role="group" aria-label="Show only" className="flex flex-wrap gap-2">
        {has.map(([g, label]) => (
          <button key={g} type="button" aria-pressed={group === g} onClick={() => { setGroup(group === g ? null : g); setLimit(PAGE); }}
            className={`min-h-9 rounded-full border px-3 text-sm ${group === g ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent'}`}>
            {label} ({count(g)})
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-lg border p-4 text-center text-sm text-muted-foreground">Nothing would change.</p>
      ) : (
        <ul aria-label="Changes" className="max-h-80 divide-y overflow-y-auto rounded-lg border text-sm">
          {shown.slice(0, limit).map((l, i) => {
            const [, label, variant] = GROUPS.find(([g]) => g === l.group)!;
            return (
              <li key={i} className="space-y-1 px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words"><span className="font-medium" translate="no">{l.name}</span>{l.category && <span className="text-xs text-muted-foreground" translate={l.entry?.type === 'category' ? undefined : 'no'}> · {l.category}</span>}</span>
                  <Badge variant={variant} className="shrink-0 text-[10px]">{label}</Badge>
                </div>
                {l.why && <p className="text-xs text-muted-foreground">{l.row !== undefined && <>Row {l.row} · </>}{WHY[l.why]}</p>}
                {l.entry?.edited && <p className="text-xs font-medium text-warning">Changed again since. Those later changes to the same details are lost.</p>}
                {l.notes?.map((n) => <p key={n} className={`text-xs ${l.group === 'problem' ? 'text-destructive' : 'text-muted-foreground'}`}>{n}</p>)}
                {l.entry?.lines.map((d, n) => (
                  <p key={n} className="break-words text-xs text-muted-foreground">
                    {d.label}: {l.group !== 'new' && <><span className="line-through">{d.from ?? 'empty'}</span> <span aria-hidden>→</span><span className="sr-only"> becomes </span> </>}
                    <span className="font-medium text-foreground">{d.to ?? 'empty'}</span>
                  </p>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > limit && <Button type="button" size="sm" variant="ghost" onClick={() => setLimit(limit + 200)}>Show more ({shown.length - limit} left)</Button>}
    </div>
  );
}

/** Tick some of a list. */
export function Checks({ label, options, value, onChange }: { label: string; options: { id: string; name: string; note?: string }[]; value: string[]; onChange: (ids: string[]) => void }) {
  const usable = options.filter((o) => !o.note).map((o) => o.id);
  const all = usable.length > 0 && usable.every((id) => value.includes(id));
  return (
    <fieldset>
      <div className="flex items-center justify-between gap-2">
        <legend className="float-left text-sm font-medium">{label}</legend>
        {usable.length > 1 && <Button type="button" size="sm" variant="ghost" onClick={() => onChange(all ? [] : usable)}>{all ? 'Untick all' : 'Tick all'}</Button>}
      </div>
      <div className="max-h-52 divide-y overflow-y-auto rounded-lg border">
        {options.map((o) => (
          <label key={o.id} className={`flex min-h-11 items-center gap-3 px-3 py-2 text-sm ${o.note ? 'text-muted-foreground' : 'cursor-pointer'}`}>
            <input type="checkbox" className="size-5 shrink-0 accent-primary" disabled={!!o.note} checked={value.includes(o.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))} />
            <span className="min-w-0 break-words">{o.name}{o.note && <span className="block text-xs">{o.note}</span>}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
