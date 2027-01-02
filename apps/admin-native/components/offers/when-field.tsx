import { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TimeField } from '@/components/menu/parts';
import { Button, IconButton, Sheet, Tap, Txt } from '@/components/ui';
import { day as dayText, dayClock } from '@/lib/format';
import { addMonths, indiaInstant, indiaTime, monthDays, SHORT_DAYS } from '@/lib/offers-when';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';

/**
 * A date and time in India. `value` and `onChange` are an ISO instant, or null for none; `empty` says what none means.
 * `atEnd`: a new date starts at 11:59 PM instead of midnight.
 */
export function WhenField({ label, value, onChange, empty, atEnd, error }: { label: string; value: string | null; onChange: (at: string | null) => void; empty: string; atEnd?: boolean; error?: string | null }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState('');
  const now = value ? indiaTime(value) : null;
  const [today] = useState(() => indiaTime(Date.now()).day);
  const show = () => { setMonth((now?.day ?? today).slice(0, 7)); setOpen(true); };
  const text = value ? dayClock(value) : empty;
  return (
    <View style={{ gap: 6 }}>
      <Txt v="small">{label}</Txt>
      <Tap onPress={show} accessibilityLabel={`${label}: ${text}`} accessibilityHint="Opens the calendar"
        style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: error ? c.danger : c.border, backgroundColor: c.card, paddingHorizontal: space.lg, paddingVertical: space.md }}>
        <Txt style={{ flex: 1 }} color={value ? 'text' : 'muted'}>{text}</Txt>
        <Ionicons name="calendar-outline" size={18} color={c.muted} />
      </Tap>
      {error ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{error}</Txt> : null}
      {open && (
        <Sheet open onClose={() => setOpen(false)} title={label}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <IconButton icon="chevron-back" label="Month before" onPress={() => setMonth(addMonths(month, -1))} />
            <Txt v="strong" style={{ flex: 1, textAlign: 'center' }}>{dayText(`${month}-01T00:00:00Z`).replace(/^\d+ /, '')}</Txt>
            <IconButton icon="chevron-forward" label="Month after" onPress={() => setMonth(addMonths(month, 1))} />
          </View>
          <View style={{ flexDirection: 'row' }}>{SHORT_DAYS.map((d) => <Txt key={d} v="small" color="muted" numberOfLines={1} style={{ width: `${100 / 7}%`, textAlign: 'center' }}>{d}</Txt>)}</View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {monthDays(month).map((d, i) => {
              const on = d !== null && d === now?.day;
              return d === null ? <View key={i} style={{ width: `${100 / 7}%` }} /> : (
                <Tap key={d} feel="select" accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={dayText(`${d}T00:00:00Z`)} onPress={() => onChange(indiaInstant(d, now?.minute ?? (atEnd ? 1439 : 0)))}
                  style={{ width: `${100 / 7}%`, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: on ? c.primary : 'transparent', borderWidth: d === today && !on ? 1 : 0, borderColor: c.primary }}>
                  <Txt num style={{ color: on ? c.onPrimary : c.text }}>{String(Number(d.slice(8)))}</Txt>
                </Tap>
              );
            })}
          </View>
          {now && <View style={{ flexDirection: 'row' }}><TimeField label="Time" value={now.minute} onChange={(m) => onChange(indiaInstant(now.day, m))} /></View>}
          <Button title="Done" onPress={() => setOpen(false)} />
          {value && <Button kind="plain" title={empty} onPress={() => { onChange(null); setOpen(false); }} />}
        </Sheet>
      )}
    </View>
  );
}
