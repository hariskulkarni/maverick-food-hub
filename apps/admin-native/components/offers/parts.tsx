/** The small parts of the promotion screens: numbers, days, the wide photo, and a line with a switch. */
import { useState, type ReactNode } from 'react';
import { Switch, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { Progress } from '@/components/menu/photo-field';
import { Button, Card, Field, IconButton, Tap, Txt, useFeedback } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { picture, saidBy, uploadPhoto } from '@/lib/menu';
import { timeText, typedAmount, typedWhole } from '@/lib/menu-rules';
import { byHours, SHORT_DAYS, type Hours } from '@/lib/offers-when';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

export function NumberField({ value, onChange, whole, ...p }: { label: string; value: string; onChange: (v: string) => void; whole?: boolean; hint?: string; error?: string | null; placeholder?: string }) {
  return <Field {...p} value={value} keyboardType={whole ? 'number-pad' : 'decimal-pad'} maxLength={9} onChangeText={(v) => onChange(whole ? typedWhole(v) : typedAmount(v))} />;
}
/** Which one wins when several fit; may be below zero. */
export function PriorityField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Field label="Priority" value={value} keyboardType="numbers-and-punctuation" maxLength={7} onChangeText={(v) => onChange(v.replace(/(?!^-)\D/g, ''))} hint="When more than one fits, the higher number wins." />;
}

export function Stepper({ label, value, onChange, least = 1 }: { label: string; value: number; onChange: (n: number) => void; least?: number }) {
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ now: value, min: least }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(Math.max(least, value + (e.nativeEvent.actionName === 'increment' ? 1 : -1)))} style={{ flexDirection: 'row', alignItems: 'center' }}>
      <IconButton icon="remove-circle-outline" label="One less" onPress={() => onChange(Math.max(least, value - 1))} />
      <Txt v="strong" num style={{ minWidth: 28, textAlign: 'center' }}>{String(value)}</Txt>
      <IconButton icon="add-circle-outline" label="One more" onPress={() => onChange(value + 1)} />
    </View>
  );
}

/** Seven days as buttons; none chosen means every day. */
export function DayPicker({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {SHORT_DAYS.map((d, i) => {
        const on = value.includes(i);
        return (
          <Tap key={d} feel="select" accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={d} onPress={() => onChange(on ? value.filter((x) => x !== i) : [...value, i].sort((a, b) => a - b))}
            style={{ flexGrow: 1, minWidth: 70, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: on ? 2 : 1, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primarySoft : c.card }}>
            <Txt v="small" style={{ color: on ? c.onPrimarySoft : c.text }}>{d}</Txt>
          </Tap>
        );
      })}
    </View>
  );
}

/** The hours of a promotion, read at a glance. */
export function HoursText({ rows }: { rows: Hours[] }) {
  if (rows.length === 0) return <Txt v="small" color="muted">All day, every day</Txt>;
  return (
    <View style={{ gap: 2 }}>
      {byHours(rows).map((w) => (
        <View key={`${w.startMin}-${w.endMin}`} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 6 }}>
          {w.days.length === 7 ? <Txt v="small" color="muted">Every day</Txt> : w.days.map((d) => <Txt key={d} v="small" color="muted">{SHORT_DAYS[d]}</Txt>)}
          {w.startMin === 0 && w.endMin === 1440 ? <Txt v="small" color="muted">All day</Txt> : <Txt v="small" num>{`${timeText(w.startMin)} – ${timeText(w.endMin)}`}</Txt>}
        </View>
      ))}
    </View>
  );
}

/** A promotion in a list. The switch stands beside the part that opens it, so TalkBack reads two things. */
export function PromoCard({ name, label, thumb, on, busy, onSwitch, onOpen, children, below }: {
  name: string; label: string; thumb?: string | null; on?: boolean; busy?: boolean; onSwitch?: (on: boolean) => void; onOpen: () => void; children: ReactNode; /** A button of its own: inside the part that opens, TalkBack could not reach it. */ below?: ReactNode;
}) {
  const { c } = useTheme();
  return (
    <Card style={{ padding: 0, gap: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Tap onPress={onOpen} accessibilityLabel={`${name}, ${label}`} style={{ flex: 1, flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg }}>
        {thumb ? <Image source={picture(thumb)} contentFit="cover" accessible={false} style={{ width: 56, height: 56, borderRadius: radius.md, backgroundColor: c.sunken }} /> : null}
        <View style={{ flex: 1, gap: 6 }}>
          <Txt v="heading" translate="no">{name}</Txt>
          {children}
        </View>
      </Tap>
      {onSwitch && <Switch value={on} disabled={busy} accessibilityLabel={`${name} switched on`} trackColor={{ true: c.primary, false: c.border }} thumbColor="#fff" onValueChange={(v) => { haptic[v ? 'on' : 'off'](); onSwitch(v); }} style={{ marginRight: space.md, minHeight: TOUCH }} />}
      </View>
      {below ? <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>{below}</View> : null}
    </Card>
  );
}

/** A wide photo from the gallery, 16 to 9, made smaller before it is sent. */
export function WidePhoto({ value, folder, onChange, onBusy }: { value: string; folder: 'offers' | 'combos'; onChange: (url: string) => void; onBusy: (busy: boolean) => void }) {
  const { c } = useTheme();
  const { toast } = useFeedback();
  const [part, setPart] = useState<number | null>(null);
  async function choose() {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [16, 9], quality: 1 });
      const a = r.canceled ? undefined : r.assets[0];
      if (!a) return;
      setPart(0);
      onBusy(true);
      const photo = ImageManipulator.manipulate(a.uri);
      if (a.width > 1600) photo.resize({ width: 1600 });
      const { uri } = await (await photo.renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
      onChange(await uploadPhoto({ uri, name: 'photo.jpg', type: 'image/jpeg' }, folder, setPart));
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setPart(null); onBusy(false); }
  }
  return (
    <View style={{ gap: space.sm }}>
      <Tap onPress={() => void choose()} disabled={part !== null} accessibilityLabel={value ? 'Photo. Change it' : 'No photo. Add one'} style={{ borderRadius: radius.lg }}>
        {value ? <Image source={picture(value)} contentFit="cover" accessible={false} style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: c.sunken }} />
          : <View style={{ minHeight: 96, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: c.sunken, padding: space.md }}><Ionicons name="image-outline" size={28} color={c.muted} /><Txt v="small" color="muted">Add a wide photo</Txt></View>}
      </Tap>
      {part !== null ? <Progress part={part} label={`Uploading ${Math.round(part * 100)}%`} /> : value ? <Button small kind="plain" title="Remove photo" onPress={() => onChange('')} style={{ minHeight: TOUCH }} /> : null}
    </View>
  );
}
