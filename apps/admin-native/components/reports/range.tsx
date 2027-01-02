/** The days of a report: a preset, or two days chosen in a calendar. Days are days in India, as on the website. */
import { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Segments } from '@/components/menu/parts';
import { Card, IconButton, Sheet, Tap, Txt } from '@/components/ui';
import { day } from '@/lib/format';
import { addMonths, dayKey, lastDays, monthGrid, PRESETS, rangeProblem, type Range } from '@/lib/reports';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

const noon = (key: string) => `${key}T12:00:00+05:30`;
const monthName = (month: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', month: 'long', year: 'numeric' }).format(new Date(noon(`${month}-01`)));
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function DayField({ label, value, max, onChange }: { label: string; value: string; max: string; onChange: (key: string) => void }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(value.slice(0, 7));
  return (
    <View style={{ flex: 1, minWidth: 140, gap: 6 }}>
      <Txt v="small">{label}</Txt>
      <Tap accessibilityLabel={`${label}: ${day(noon(value))}`} accessibilityHint="Opens the calendar" onPress={() => { setMonth(value.slice(0, 7)); setOpen(true); }}
        style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, paddingHorizontal: space.md }}>
        <Ionicons name="calendar-outline" size={18} color={c.muted} />
        <Txt num style={{ flex: 1 }}>{day(noon(value))}</Txt>
      </Tap>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <IconButton icon="chevron-back" label="Month before" onPress={() => setMonth(addMonths(month, -1))} />
          <Txt v="heading" accessibilityLiveRegion="polite" style={{ flex: 1, textAlign: 'center' }}>{monthName(month)}</Txt>
          {month < max.slice(0, 7) ? <IconButton icon="chevron-forward" label="Next month" onPress={() => setMonth(addMonths(month, 1))} /> : <View style={{ width: TOUCH }} />}
        </View>
        <View>
          <View style={{ flexDirection: 'row' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {WEEK.map((w) => <Txt key={w} v="small" color="muted" numberOfLines={1} maxFontSizeMultiplier={1.1} style={{ flex: 1, textAlign: 'center' }}>{w}</Txt>)}
          </View>
          {monthGrid(month).map((week, i) => (
            <View key={i} style={{ flexDirection: 'row' }}>
              {week.map((key, j) => {
                if (!key) return <View key={j} style={{ flex: 1 }} />;
                const on = key === value;
                return (
                  <Tap key={key} feel="select" disabled={key > max} accessibilityLabel={day(noon(key))} accessibilityState={{ selected: on, disabled: key > max }} onPress={() => { setOpen(false); onChange(key); }}
                    style={{ flex: 1, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: on ? c.primary : c.raised }}>
                    <Txt num maxFontSizeMultiplier={1.3} v={on ? 'strong' : 'body'} color={on ? 'onPrimary' : 'text'}>{Number(key.slice(8))}</Txt>
                  </Tap>
                );
              })}
            </View>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

export function RangePicker({ value, onChange, maxDays }: { value: Range; onChange: (r: Range) => void; maxDays?: number }) {
  const today = dayKey();
  const preset = PRESETS.find((p) => { const r = lastDays(Number(p.id)); return r.from === value.from && r.to === value.to; })?.id ?? null;
  const problem = rangeProblem(value, maxDays);
  return (
    <Card>
      <Segments label="Days" value={preset} options={PRESETS} onChange={(id) => onChange(lastDays(Number(id)))} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <DayField label="From" value={value.from} max={today} onChange={(from) => onChange({ ...value, from })} />
        <DayField label="To" value={value.to} max={today} onChange={(to) => onChange({ ...value, to })} />
      </View>
      {problem ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{problem}</Txt> : null}
    </Card>
  );
}
