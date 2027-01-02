/** Stars, bars and pictures of the guest and support screens. */
import { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Button, Sheet, Tap, Txt } from '@/components/ui';
import { picture } from '@/lib/menu';
import { radius, space, useTheme, type Tone } from '@/lib/theme';

export function Stars({ n, label }: { n: number | null; label?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {label ? <Txt v="small" color="muted">{label}</Txt> : null}
      {n === null ? <Txt v="small" color="muted">No rating</Txt> : (
        <View accessible accessibilityLabel={`${n} out of 5 stars`} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          {[1, 2, 3, 4, 5].map((i) => <Ionicons key={i} name={i <= n ? 'star' : 'star-outline'} size={16} color={i <= n ? c.warning : c.muted} />)}
          <Txt v="small" num style={{ marginLeft: 4 }}>{n}</Txt>
        </View>
      )}
    </View>
  );
}

/** One line of a bar chart. The number is written beside it, so the bar needs no label of its own. */
export function Bar({ name, raw, value, part, tone = 'primary' }: { name: string; raw?: boolean; value: string; /** 0 to 1 */ part: number; tone?: Tone }) {
  const { c, tone: T } = useTheme();
  return (
    <View accessible accessibilityLabel={`${name}: ${value}`} style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Txt v="small" translate={raw ? 'no' : undefined} style={{ flex: 1 }}>{name}</Txt>
        <Txt v="small" num color="muted">{value}</Txt>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: c.sunken, overflow: 'hidden' }}>
        <View style={{ height: 8, borderRadius: 4, width: `${Math.round(Math.max(0, Math.min(1, part)) * 100)}%`, backgroundColor: T(tone).fg }} />
      </View>
    </View>
  );
}

/** Small pictures; a press shows one large. */
export function Photos({ items, label }: { items: { url: string; small?: string | null }[]; label: string }) {
  const { c } = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  if (!items.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {items.map((p) => (
        <Tap key={p.url} onPress={() => setOpen(p.url)} accessibilityLabel={label} style={{ borderRadius: radius.sm }}>
          <Image source={picture(p.small ?? p.url)} contentFit="cover" style={{ width: 76, height: 76, borderRadius: radius.sm, backgroundColor: c.sunken }} />
        </Tap>
      ))}
      <Sheet open={!!open} onClose={() => setOpen(null)} title={label}>
        {open && <Image source={picture(open)} contentFit="contain" accessibilityLabel={label} style={{ width: '100%', aspectRatio: 1, borderRadius: radius.md, backgroundColor: c.sunken }} />}
        <Button title="Close" kind="outline" onPress={() => setOpen(null)} />
      </Sheet>
    </View>
  );
}
