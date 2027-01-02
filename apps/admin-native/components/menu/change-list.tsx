/** What a bulk action would do, before it is done: a count for each kind of change, which also filters, and old and new values. */
import { useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Chips, Txt } from '@/components/ui';
import { space, useTheme, type Tone } from '@/lib/theme';

export interface Entry {
  id: string; type: 'item' | 'category'; kind: 'new' | 'changed' | 'off' | 'removed'; category: string; name: string;
  lines: { label: string; from: string | null; to: string | null }[]; edited?: boolean; row?: number; why?: 'id' | 'name' | 'only' | 'chosen' | 'new';
}
export interface Problem { row?: number; category: string; name: string; reasons: string[] }
type Group = Entry['kind'] | 'unchanged' | 'left' | 'problem';
interface Line { group: Group; name: string; category: string; notes?: string[]; entry?: Entry; row?: number; why?: Entry['why'] }

const WHY: Record<NonNullable<Entry['why']>, string> = {
  id: 'Found by its ID', name: 'Same name in this category', only: 'The only dish with this name', chosen: 'Your choice', new: 'Not on your menu yet',
};
const GROUPS: [Group, string, Tone][] = [
  ['problem', 'Problems', 'danger'], ['new', 'New', 'success'], ['changed', 'Changed', 'primary'], ['off', 'Switched off', 'warning'],
  ['removed', 'Removed', 'danger'], ['left', 'Left out', 'neutral'], ['unchanged', 'Unchanged', 'neutral'],
];
const PAGE = 40;

export function ChangeList({ entries, problems = [], left = [], unchanged = [] }: {
  entries: Entry[]; problems?: Problem[]; left?: Problem[]; unchanged?: { category: string; name: string; row?: number; why?: Entry['why'] }[];
}) {
  const { c } = useTheme();
  const [chosen, setChosen] = useState<Group | 'all'>('all');
  const [limit, setLimit] = useState(PAGE);
  const noted = (group: Group, list: Problem[]): Line[] => list.map((p) => ({ group, name: p.name || '(no name)', category: p.category, notes: [...(p.row ? [`Row ${p.row}`] : []), ...p.reasons] }));
  const lines: Line[] = [
    ...noted('problem', problems),
    ...entries.map((e) => ({ group: e.kind, name: e.name, category: e.type === 'category' ? 'Category' : e.category, entry: e, row: e.row, why: e.why })),
    ...noted('left', left),
    ...unchanged.map((u) => ({ group: 'unchanged' as const, ...u })),
  ];
  const count = (g: Group) => lines.filter((l) => l.group === g).length;
  const has = GROUPS.filter(([g]) => count(g) > 0);
  const group = chosen !== 'all' && count(chosen) > 0 ? chosen : 'all';
  // Without a filter, show what needs a look. Unchanged dishes are only counted.
  const shown = lines.filter((l) => (group === 'all' ? l.group !== 'unchanged' : l.group === group));
  return (
    <View style={{ gap: space.sm }}>
      {has.length > 0 && (
        <View style={{ marginHorizontal: -space.lg }}>
          <Chips value={group} onChange={(g) => { setChosen(g); setLimit(PAGE); }} items={[{ id: 'all', label: 'All' }, ...has.map(([id, label]) => ({ id, label, count: count(id) }))]} />
        </View>
      )}
      {shown.length === 0 && <Txt color="muted" style={{ textAlign: 'center', paddingVertical: space.lg }}>Nothing would change.</Txt>}
      {shown.slice(0, limit).map((l, i) => {
        const [, label, tone] = GROUPS.find(([g]) => g === l.group)!;
        return (
          <View key={i} style={{ gap: 2, paddingVertical: space.sm, borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Txt v="strong" translate="no">{l.name}</Txt>
                {l.category ? <Txt v="small" color="muted" translate={l.entry?.type === 'category' ? undefined : 'no'}>{l.category}</Txt> : null}
              </View>
              <Badge text={label} tone={tone} />
            </View>
            {l.why && <Txt v="small" color="muted">{WHY[l.why]}</Txt>}
            {l.row !== undefined && <Txt v="small" color="muted">{`Row ${l.row}`}</Txt>}
            {l.entry?.edited && <Txt v="small" color="warning">Changed again since. Those later changes to the same details are lost.</Txt>}
            {l.notes?.map((n) => <Txt key={n} v="small" color={l.group === 'problem' ? 'danger' : 'muted'}>{n}</Txt>)}
            {l.entry?.lines.map((d, n) => (
              <Txt key={n} v="small" color="muted" accessibilityLabel={l.group === 'new' ? `${d.label}: ${d.to ?? 'empty'}` : `${d.label}: ${d.from ?? 'empty'} becomes ${d.to ?? 'empty'}`}>
                <Txt v="small" color="muted">{d.label}</Txt>{': '}
                {l.group !== 'new' && <><Txt v="small" color="muted" style={{ textDecorationLine: 'line-through' }}>{d.from ?? 'empty'}</Txt>{' → '}</>}
                <Txt v="small">{d.to ?? 'empty'}</Txt>
              </Txt>
            ))}
          </View>
        );
      })}
      {shown.length > limit && <Button kind="outline" title={`Show more (${shown.length - limit} left)`} onPress={() => setLimit(limit + 100)} />}
    </View>
  );
}
