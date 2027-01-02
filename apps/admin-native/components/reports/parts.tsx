/** Cards, bars and tiles of the report screens. Every bar also says its number. */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Card, StatTile, Txt } from '@/components/ui';
import { radius, space, useTheme } from '@/lib/theme';

export function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <Card>
      <Txt v="heading" accessibilityRole="header">{title}</Txt>
      {sub ? <Txt v="small" color="muted">{sub}</Txt> : null}
      {children}
    </Card>
  );
}

export interface BarItem { id: string; label: string; /** Length of the bar. */ n: number; text: string; raw?: boolean }
export function BarList({ items, empty = 'No data yet.' }: { items: BarItem[]; empty?: string }) {
  const { c } = useTheme();
  const max = Math.max(1, ...items.map((i) => i.n));
  if (items.length === 0) return <Txt color="muted">{empty}</Txt>;
  return (
    <View style={{ gap: space.md }}>
      {items.map((i) => (
        <View key={i.id} accessible accessibilityLabel={`${i.label}: ${i.text}`} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <Txt v="small" style={{ flex: 1 }} translate={i.raw ? 'no' : undefined}>{i.label}</Txt>
            <Txt v="small" num>{i.text}</Txt>
          </View>
          <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.sunken, overflow: 'hidden' }}>
            <View style={{ height: 8, width: `${(Math.max(0, i.n) / max) * 100}%`, borderRadius: radius.pill, backgroundColor: c.primary }} />
          </View>
        </View>
      ))}
    </View>
  );
}

export const Tiles = ({ items }: { items: { label: string; value: string; sub?: string }[] }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{items.map((i) => <StatTile key={i.label} {...i} />)}</View>
);
