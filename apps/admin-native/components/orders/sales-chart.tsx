/** Bars of the dashboard. Press a bar to read its value. */
import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { Txt } from '@/components/ui';
import { clock, day, money } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/lib/theme';

const H = 140;
interface Bar { id: string; value: number; /** What it says when pressed. */ text: string; label: string }

/** `first` is the bar that is read out before one is pressed. */
function Bars({ data, first }: { data: Bar[]; first: Bar | undefined }) {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);
  const slot = w / Math.max(1, data.length);
  const shown = data.find((d) => d.id === picked) ?? first;
  if (!shown) return <Txt color="muted">No orders yet.</Txt>;
  return (
    <View style={{ gap: 6 }}>
      <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
        <Txt v="title" num>{shown.text}</Txt>
        <Txt v="small" color="muted">{shown.label}</Txt>
      </View>
      <View
        accessible accessibilityRole="adjustable" accessibilityLabel={`${shown.label}: ${shown.text}`}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => setPicked(data[data.indexOf(shown) + (e.nativeEvent.actionName === 'increment' ? 1 : -1)]?.id ?? shown.id)}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderRelease={(e) => { const d = data[Math.floor(e.nativeEvent.locationX / slot)]; if (d) { haptic.select(); setPicked(d.id); } }}
      >
        {w > 0 && (
          <Svg width={w} height={H} pointerEvents="none">
            {[0.25, 0.5, 0.75].map((y) => <Line key={y} x1={0} x2={w} y1={H * y} y2={H * y} stroke={c.border} strokeDasharray="3 5" />)}
            {data.map((d, i) => {
              const h = d.value > 0 ? Math.max(4, (d.value / max) * (H - 4)) : 2;
              return <Rect key={d.id} x={i * slot + slot * 0.15} y={H - h} width={slot * 0.7} height={h} rx={Math.min(5, h / 2)} fill={d === shown ? c.primary : c.primarySoft} />;
            })}
          </Svg>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Txt v="small" color="muted">{data[0]!.label}</Txt>
        <Txt v="small" color="muted">{data[data.length - 1]!.label}</Txt>
      </View>
    </View>
  );
}

export function SalesChart({ data }: { data: { day: string; revenue: number }[] }) {
  const bars = data.map((d) => ({ id: d.day, value: d.revenue, text: money(d.revenue), label: day(`${d.day}T12:00:00+05:30`) }));
  return <Bars data={bars} first={bars[bars.length - 1]} />;
}

const hourText = (hour: number) => clock(`2027-01-01T${String(hour).padStart(2, '0')}:00:00+05:30`);
/** Opens on the busiest hour. */
export function PeakHours({ data }: { data: { hour: number; count: number }[] }) {
  const bars = data.map((d) => ({ id: String(d.hour), value: d.count, text: `${d.count} orders`, label: hourText(d.hour) }));
  const busiest = bars.reduce<Bar | undefined>((a, b) => (b.value > (a?.value ?? 0) ? b : a), undefined);
  return <Bars data={bars} first={busiest} />;
}
