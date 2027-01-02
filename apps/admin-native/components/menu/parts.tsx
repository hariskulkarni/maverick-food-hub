/** The small parts of the menu screens: marks, choices, ticks, times, and not losing what was typed. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { usePreventRemove } from 'expo-router';
import { Button, Field, SearchField, Sheet, Tap, Txt, useFeedback } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { picture } from '@/lib/menu';
import { DAYS, timeText } from '@/lib/menu-rules';
import { saysNonVeg } from '@/lib/menu-veg-mark';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

/** The square mark every Indian menu carries. Its shape differs too, so colour does not carry it alone. */
export function VegMark({ veg, size = 16 }: { veg: boolean; size?: number }) {
  const { c } = useTheme();
  const color = veg ? c.success : c.danger;
  return (
    <View accessible accessibilityLabel={veg ? 'Veg' : 'Non-veg'} style={{ width: size, height: size, borderRadius: 3, borderWidth: 1.5, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
      {veg ? <View style={{ width: size / 2, height: size / 2, borderRadius: size, backgroundColor: color }} /> : <Ionicons name="triangle" size={size / 2} color={color} />}
    </View>
  );
}

export function DishPhoto({ src, size = 60 }: { src: string | null | undefined; size?: number }) {
  const { c } = useTheme();
  const box = { width: size, height: size, borderRadius: radius.md, backgroundColor: c.sunken };
  return src
    ? <Image source={picture(src)} style={box} contentFit="cover" transition={120} recyclingKey={src} accessible={false} />
    : <View style={[box, { alignItems: 'center', justifyContent: 'center' }]}><Ionicons name="image-outline" size={size / 2.6} color={c.muted} /></View>;
}

export function Note({ children, tone = 'warning' }: { children: ReactNode; tone?: 'warning' | 'danger' | 'info' | 'neutral' }) {
  const k = useTheme().tone(tone);
  return <View style={{ backgroundColor: k.bg, borderRadius: radius.md, padding: space.md }}><Txt v="small" style={{ color: tone === 'neutral' ? undefined : k.fg }}>{children}</Txt></View>;
}

/** A line with a tick box. */
export function Tick({ title, sub, on, onPress, raw, disabled, part }: { title: string; sub?: string; on: boolean; onPress: () => void; raw?: boolean; disabled?: boolean; /** Some of what is under it is ticked. */ part?: boolean }) {
  const { c } = useTheme();
  return (
    <Tap feel="select" onPress={onPress} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked: part ? 'mixed' : on, disabled: !!disabled }} accessibilityLabel={sub ? `${title}, ${sub}` : title}
      style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
      <Ionicons name={part ? 'remove-circle' : on ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={on || part ? c.primary : c.muted} />
      <View style={{ flex: 1 }}>
        <Txt translate={raw ? 'no' : undefined}>{title}</Txt>
        {sub ? <Txt v="small" color="muted">{sub}</Txt> : null}
      </View>
    </Tap>
  );
}

/** Tick some of a list. */
export function Ticks({ label, options, value, onChange }: { label: string; options: { id: string; name: string; note?: string }[]; value: string[]; onChange: (ids: string[]) => void }) {
  const usable = options.filter((o) => !o.note).map((o) => o.id);
  const all = usable.length > 0 && usable.every((id) => value.includes(id));
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt v="heading" style={{ flex: 1 }}>{label}</Txt>
        {usable.length > 1 && <Button small kind="plain" title={all ? 'Untick all' : 'Tick all'} onPress={() => onChange(all ? [] : usable)} style={{ minHeight: TOUCH }} />}
      </View>
      {options.map((o) => <Tick key={o.id} raw title={o.name} sub={o.note} disabled={!!o.note} on={value.includes(o.id)} onPress={() => onChange(value.includes(o.id) ? value.filter((v) => v !== o.id) : [...value, o.id])} />)}
    </View>
  );
}

export interface Choice<T extends string> { id: T; label: string; sub?: string; /** The label is a name, not a text of the app. */ raw?: boolean }
const LONG = 12;
/** One of several, chosen in a panel from below. Long lists get a search. */
export function Pick<T extends string>({ label, value, options, onChange, error, placeholder = 'Choose', disabled }: {
  label: string; value: T | null; options: Choice<T>[]; onChange: (v: T) => void; error?: string | null; placeholder?: string; disabled?: boolean;
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const now = options.find((o) => o.id === value);
  return (
    <View style={{ gap: 6 }}>
      <Txt v="small">{label}</Txt>
      <Tap disabled={disabled} onPress={() => setOpen(true)} accessibilityLabel={`${label}: ${now?.label ?? placeholder}`} accessibilityHint="Opens the choices"
        style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: error ? c.danger : c.border, backgroundColor: c.card, paddingHorizontal: space.lg, paddingVertical: space.md }}>
        <Txt style={{ flex: 1 }} color={now ? 'text' : 'muted'} translate={now?.raw ? 'no' : undefined}>{now?.label ?? placeholder}</Txt>
        <Ionicons name="chevron-down" size={18} color={c.muted} />
      </Tap>
      {error ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{error}</Txt> : null}
      <ChoiceSheet open={open} title={label} value={value} options={options} onClose={() => setOpen(false)} onChange={(v) => { setOpen(false); onChange(v); }} />
    </View>
  );
}

export function ChoiceSheet<T extends string>({ open, title, value, options, onClose, onChange }: { open: boolean; title: string; value: T | null; options: Choice<T>[]; onClose: () => void; onChange: (v: T) => void }) {
  const { c } = useTheme();
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const found = options.filter((o) => !q || o.label.toLowerCase().includes(q));
  const close = () => { setSearch(''); onClose(); };
  return (
    <Sheet open={open} onClose={close} title={title}>
      {options.length > LONG && <SearchField value={search} onChangeText={setSearch} placeholder="Search" />}
      {/* shortcut: 60 at a time without a virtual list, the search finds the rest. */}
      {found.slice(0, 60).map((o) => (
        <Tap key={o.id} feel="select" accessibilityRole="radio" accessibilityState={{ checked: o.id === value }} accessibilityLabel={o.sub ? `${o.label}, ${o.sub}` : o.label} onPress={() => { setSearch(''); onChange(o.id); }}
          style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: o.id === value ? c.primarySoft : 'transparent' }}>
          <View style={{ flex: 1 }}>
            <Txt v={o.id === value ? 'strong' : 'body'} translate={o.raw ? 'no' : undefined}>{o.label}</Txt>
            {o.sub ? <Txt v="small" color="muted">{o.sub}</Txt> : null}
          </View>
          {o.id === value && <Ionicons name="checkmark" size={20} color={c.primary} />}
        </Tap>
      ))}
      {found.length > 60 && <Txt v="small" color="muted">{`${found.length - 60} more. Type a part of the name.`}</Txt>}
      {found.length === 0 && <Txt color="muted">Nothing found.</Txt>}
    </Sheet>
  );
}

/** A few choices beside each other, all visible. */
export function Segments<T extends string | number>({ label, value, options, onChange }: { label: string; value: T | null; options: { id: T; label: string; tone?: 'success' | 'danger' }[]; onChange: (v: T) => void }) {
  const { c, tone } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Txt v="small">{label}</Txt>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {options.map((o) => {
          const on = o.id === value;
          const k = tone(o.tone ?? 'primary');
          return (
            <Tap key={o.id} feel="select" accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label} onPress={() => onChange(o.id)}
              style={{ flexGrow: 1, minHeight: TOUCH, paddingHorizontal: space.md, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: on ? 2 : 1, borderColor: on ? k.fg : c.border, backgroundColor: on ? k.bg : c.card }}>
              <Txt v="small" style={{ color: on ? k.fg : c.text }}>{o.label}</Txt>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

/** Two buttons instead of a switch: a switch that starts on "veg" puts a green mark on food nobody looked at. */
export function VegChoice({ value, name, onChange }: { value: boolean | null; name?: string; onChange: (veg: boolean) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Segments label="Veg or non-veg" value={value === null ? null : value ? 'veg' : 'nonveg'} options={[{ id: 'veg', label: 'Veg', tone: 'success' }, { id: 'nonveg', label: 'Non-veg', tone: 'danger' }]} onChange={(v) => onChange(v === 'veg')} />
      {value === null && <Txt v="small" color="muted">Choose veg or non-veg. Egg counts as non-veg.</Txt>}
      {value === true && saysNonVeg(name) && <Txt v="small" color="danger" accessibilityLiveRegion="polite">The name says meat, fish or egg. Egg counts as non-veg.</Txt>}
    </View>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
/** A time of day in minutes. `end` also offers midnight as the end of the day. */
export function TimeField({ label, value, onChange, end }: { label: string; value: number; onChange: (min: number) => void; end?: boolean }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const hour = value === 1440 ? 24 : Math.floor(value / 60);
  const minute = value % 60;
  const minutes = [...new Set([...Array.from({ length: 12 }, (_, i) => i * 5), minute])].sort((a, b) => a - b);
  const cell = (key: string, text: string, on: boolean, press: () => void) => (
    <Tap key={key} feel="select" accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={text} onPress={press}
      style={{ width: '22.5%', flexGrow: 1, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: on ? c.primary : c.sunken }}>
      <Txt v="small" num style={{ color: on ? c.onPrimary : c.text }}>{text}</Txt>
    </Tap>
  );
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <Txt v="small" color="muted">{label}</Txt>
      <Tap onPress={() => setOpen(true)} accessibilityLabel={`${label}: ${timeText(value)}`} style={{ minHeight: TOUCH, justifyContent: 'center', alignItems: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, paddingHorizontal: space.sm }}>
        <Txt v="strong" num>{timeText(value)}</Txt>
      </Tap>
      <Sheet open={open} onClose={() => setOpen(false)} title={`${label}: ${timeText(value)}`}>
        <Txt v="small" color="muted">Hour</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {HOURS.map((h) => cell(`h${h}`, timeText(h * 60).replace(':00', ''), h === hour, () => onChange(h * 60 + minute)))}
          {end && cell('h24', 'Midnight', hour === 24, () => onChange(1440))}
        </View>
        <Txt v="small" color="muted">Minutes</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {minutes.map((m) => cell(`m${m}`, `:${String(m).padStart(2, '0')}`, hour !== 24 && m === minute, () => onChange((hour === 24 ? 23 : hour) * 60 + m)))}
        </View>
        <Button title="Done" onPress={() => setOpen(false)} />
      </Sheet>
    </View>
  );
}

/** Monday to Sunday chips with a count under each. */
export const dayChips = (count: (day: number) => number) => DAYS.map((d, i) => ({ id: String(i), label: d.slice(0, 3), count: count(i) || undefined }));

/**
 * Asks before the screen closes with something unsaved, the Back gesture included. With `stepBack`, Back goes one step
 * back inside the screen instead. Returns how to leave after saving, without the question.
 */
export function useUnsaved(dirty: boolean, stepBack?: (() => void) | null): (go: () => void) => void {
  const { ask } = useFeedback();
  const [left, setLeft] = useState(false);
  const disable = usePreventRemove((dirty || !!stepBack) && !left, ({ repeat }) => {
    if (stepBack) { stepBack(); return; }
    void ask({ title: 'Leave without saving?', body: 'What you changed here is not saved yet.', yes: 'Leave without saving', no: 'Keep editing', danger: true })
      .then((yes) => { if (yes !== null) { setLeft(true); repeat(); } });
  });
  return (go) => { setLeft(true); disable(); go(); };
}

/** A short form in a panel. Closing it with something unsaved asks first. */
export function FormSheet({ open, title, dirty, busy, save = 'Save', canSave, error, onSave, onClose, children }: {
  open: boolean; title: string; dirty: boolean; /** Said here: a toast would be behind the panel. */ error?: string | null; busy?: boolean; save?: string; canSave: boolean; onSave: () => void; onClose: () => void; children: ReactNode;
}) {
  const { ask } = useFeedback();
  const close = async () => {
    if (dirty && (await ask({ title: 'Close without saving?', body: 'What you changed here is not saved yet.', yes: 'Close without saving', no: 'Keep editing', danger: true })) === null) return;
    onClose();
  };
  return (
    <Sheet open={open} onClose={() => void close()} title={title} busy={busy}>
      {children}
      {error ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{error}</Txt> : null}
      <Button title={save} busy={busy} disabled={!canSave} onPress={onSave} />
    </Sheet>
  );
}

/** Asks for one name. */
export function NameSheet({ open, title, label, value = '', save, max = 120, run, onClose }: { open: boolean; title: string; label: string; value?: string; save: string; max?: number; /** Returns what is wrong, or null when it is saved. */ run: (name: string) => Promise<string | null>; onClose: () => void }) {
  const [name, setName] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = () => { setName(value); setError(null); onClose(); };
  const go = async () => {
    setBusy(true);
    const wrong = await run(name.trim());
    setBusy(false);
    if (wrong) { haptic.refused(); setError(wrong); } else end();
  };
  return (
    <FormSheet open={open} title={title} dirty={name.trim() !== value} busy={busy} save={save} canSave={!!name.trim() && name.trim() !== value} onSave={() => void go()} onClose={end}>
      <Field label={label} value={name} maxLength={max} autoFocus error={error} onChangeText={(v) => { setName(v); setError(null); }} returnKeyType="done" />
    </FormSheet>
  );
}

/** A list copied from a spreadsheet or a message. A name box on the phone would put it all on one line. */
export function PasteSheet({ open, hint, onClose, onText }: { open: boolean; hint: string; onClose: () => void; onText: (text: string) => void }) {
  const [text, setText] = useState('');
  const end = () => { setText(''); onClose(); };
  return (
    <FormSheet open={open} title="Paste a list" dirty={!!text.trim()} save="Use this list" canSave={!!text.trim()} onSave={() => { onText(text); end(); }} onClose={end}>
      <Txt color="muted">{hint}</Txt>
      <Field label="Your list, one on each line" value={text} onChangeText={setText} multiline style={{ minHeight: 160, textAlignVertical: 'top' }} />
    </FormSheet>
  );
}
