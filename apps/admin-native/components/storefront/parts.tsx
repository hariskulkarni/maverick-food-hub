/** Small pieces that the storefront screens share. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MediaField } from '@/components/content/media-field';
import { Card, Field, IconButton, Tap, Toggle, Txt } from '@/components/ui';
import { moved, typedWhole } from '@/lib/menu-rules';
import { COLOUR } from '@/lib/storefront';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

export function Part({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <Card style={{ gap: space.lg }}>
      <View style={{ gap: 2 }}>
        <Txt v="heading" accessibilityRole="header">{title}</Txt>
        {sub ? <Txt v="small" color="muted">{sub}</Txt> : null}
      </View>
      {children}
    </Card>
  );
}

const COLOURS = ['#f23e5c', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0d9488', '#2563eb', '#7c3aed', '#111827', '#ffffff'];
export function Colour({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const { c } = useTheme();
  const good = COLOUR.test(value);
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        <View style={{ width: 52, height: 52, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: good ? value : c.sunken, alignItems: 'center', justifyContent: 'center' }}>{!good && <Ionicons name="help" size={20} color={c.muted} />}</View>
        <View style={{ flex: 1 }}><Field label={label} value={value} maxLength={7} autoCapitalize="none" autoCorrect={false} onChangeText={(t) => onChange(t.trim())} /></View>
      </View>
      {!good && <Txt v="small" color="danger" accessibilityLiveRegion="polite">Write # and six letters or digits, for example #16a34a.</Txt>}
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {COLOURS.map((x) => (
          <Tap key={x} feel="select" accessibilityRole="radio" accessibilityState={{ checked: x === value.toLowerCase() }} accessibilityLabel={`Colour ${x}`} onPress={() => onChange(x)} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: x, borderWidth: x === value.toLowerCase() ? 3 : 1, borderColor: x === value.toLowerCase() ? c.text : c.border }} />
          </Tap>
        ))}
      </View>
    </View>
  );
}

/** A whole number. Empty is NaN, which `designProblem` refuses. */
export function NumberField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const bad = !(value >= min && value <= max);
  return <Field label={label} hint={hint} value={Number.isNaN(value) ? '' : String(value)} keyboardType="number-pad" maxLength={3} error={bad ? `Type ${min} to ${max}.` : null} onChangeText={(t) => { const n = typedWhole(t); onChange(n === '' ? NaN : Number(n)); }} />;
}

export function LinkField(p: { label: string; hint?: string; value?: string; onChange: (v: string) => void }) {
  return <Field label={p.label} hint={p.hint} value={p.value ?? ''} maxLength={2048} keyboardType="url" autoCapitalize="none" autoCorrect={false} onChangeText={p.onChange} />;
}

/** From the phone, or a web address of something that is already online. */
export function Media({ kind = 'image', label, value, onChange, onBusy }: { kind?: 'image' | 'video'; label: string; value?: string; onChange: (url: string) => void; onBusy: (busy: boolean) => void }) {
  const video = kind === 'video';
  return (
    <View style={{ gap: space.md }}>
      <MediaField kind={kind} label={label} hint={video ? 'MP4 or WebM, best below 5 MB. 50 MB is the largest.' : undefined} value={value ?? ''} folder="banners" onChange={onChange} onBusy={onBusy} />
      <LinkField label={video ? 'Or the web address of a video' : 'Or the web address of a picture'} hint={video ? 'An MP4 or WebM file, YouTube or Vimeo.' : undefined} value={value} onChange={onChange} />
    </View>
  );
}

export interface Play { autoplay?: boolean; loop?: boolean; muted?: boolean }
export function PlayRules({ value, onChange }: { value: Play; onChange: (p: Play) => void }) {
  return (
    <View>
      <Toggle title="Start by itself" value={value.autoplay ?? true} onChange={(autoplay) => onChange({ autoplay })} />
      <Toggle title="Play again and again" value={value.loop ?? true} onChange={(loop) => onChange({ loop })} />
      <Toggle title="Without sound" value={value.muted ?? true} onChange={(muted) => onChange({ muted })} />
    </View>
  );
}

/** Changes one thing of a list; the function form gets it as it is at that moment, for an upload that ends later. */
export type Change<T> = (patch: Partial<T> | ((now: T) => Partial<T>)) => void;
/** Things in an order: one is open at a time, each can go up, down or away. `locked` while an upload is on its way to one of them. */
export function Ordered<T>({ items, name, about, onChange, locked, children }: { items: T[]; name: (i: number) => string; about: (item: T) => string; onChange: (f: (items: T[]) => T[]) => void; locked: boolean; children: (item: T, change: Change<T>) => ReactNode }) {
  const { c } = useTheme();
  const [open, setOpen] = useState<number | null>(null);
  const [count, setCount] = useState(items.length);
  // A new one opens by itself.
  if (items.length !== count) { setCount(items.length); if (items.length > count) setOpen(items.length - 1); }
  const move = (i: number, to: number) => { onChange((l) => moved(l, i, to)); setOpen((o) => (o === i ? to : o === to ? i : o)); };
  return (
    <>
      {items.map((item, i) => (
        <View key={(item as { id?: string }).id ?? i} style={{ borderWidth: 1, borderColor: c.border, borderRadius: radius.md, overflow: 'hidden' }}>
          <Tap onPress={() => setOpen(open === i ? null : i)} accessibilityLabel={`${name(i)}, ${about(item)}`} accessibilityState={{ expanded: open === i }} style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm }}>
            <View style={{ flex: 1 }}><Txt v="strong">{name(i)}</Txt><Txt v="small" color="muted" numberOfLines={1}>{about(item)}</Txt></View>
            <Ionicons name={open === i ? 'chevron-up' : 'chevron-down'} size={20} color={c.muted} />
          </Tap>
          {open === i && (
            <View style={{ padding: space.md, paddingTop: 0, gap: space.lg }}>
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                {!locked && i > 0 && <IconButton icon="arrow-up" label="Move up" onPress={() => move(i, i - 1)} />}
                {!locked && i < items.length - 1 && <IconButton icon="arrow-down" label="Move down" onPress={() => move(i, i + 1)} />}
                {!locked && <IconButton icon="trash-outline" tone="danger" label={`Remove ${name(i)}`} onPress={() => { setOpen(null); onChange((l) => l.filter((_, x) => x !== i)); }} />}
              </View>
              {children(item, (patch) => onChange((l) => l.map((x, n) => (n === i ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x))))}
            </View>
          )}
        </View>
      ))}
    </>
  );
}
