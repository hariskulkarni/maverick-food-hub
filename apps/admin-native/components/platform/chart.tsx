/** Charts of the platform dashboard, drawn with react-native-svg from the numbers the website's dashboard shows. */
import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { Card, Txt, type IconName } from '@/components/ui';
import { day, money } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { radius, space, useTheme, type Tone } from '@/lib/theme';
import { trend } from './rules';

function Sparkline({ data, tone }: { data: number[]; tone: Tone }) {
  const { tone: T } = useTheme();
  const top = Math.max(...data, 1);
  const line = data.map((v, i) => `${i ? 'L' : 'M'}${(i * 100) / Math.max(1, data.length - 1)},${28 - (v / top) * 26}`).join(' ');
  return (
    <Svg width="100%" height={32} viewBox="0 0 100 30" preserveAspectRatio="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={`${line} L100,30 L0,30 Z`} fill={T(tone).bg} />
      <Path d={line} fill="none" stroke={T(tone).fg} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </Svg>
  );
}

/** A number of this week, how it moved against last week, and its last 14 days. */
export function Kpi({ label, value, delta, data, icon, tone }: { label: string; value: string; delta: number; data?: number[]; icon: IconName; tone: Tone }) {
  const { tone: T } = useTheme();
  const t = trend(delta);
  return (
    <Card style={{ flex: 1, minWidth: 148 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Ionicons name={icon} size={18} color={T(tone).fg} />
        <Txt v="small" color="muted" style={{ flex: 1 }}>{label}</Txt>
      </View>
      <Txt v="title" num adjustsFontSizeToFit numberOfLines={1}>{value}</Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Ionicons name={t.icon} size={15} color={T(t.tone).fg} />
        <Txt v="small" style={{ color: T(t.tone).fg, flex: 1 }}>{t.text}</Txt>
      </View>
      {data && <Sparkline data={data} tone={tone} />}
    </Card>
  );
}

const H = 140;
/** Sales per day, oldest first, today last. Press or slide over the bars to read a day. */
export function SalesChart({ data }: { data: number[] }) {
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const [now] = useState(() => Date.now());
  const top = Math.max(...data, 1);
  const step = width / data.length;
  const dateOf = (i: number) => day(new Date(now - (data.length - 1 - i) * 86_400_000));
  const pick = (x: number) => {
    const i = Math.min(data.length - 1, Math.max(0, Math.floor(x / step)));
    if (width && i !== at) { haptic.select(); setAt(i); }
  };
  const mean = Math.round(data.reduce((s, x) => s + x, 0) / data.length);
  const peak = data.indexOf(Math.max(...data));
  const shown = at ?? data.length - 1;
  return (
    <Card>
      <Txt v="heading" accessibilityRole="header">Sales, last 30 days</Txt>
      <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
        <Txt v="title" num>{money(data[shown])}</Txt>
        <Txt v="small" color="muted">{at === null ? 'Today' : dateOf(shown)}</Txt>
      </View>
      <View
        accessible accessibilityRole="adjustable"
        accessibilityLabel={`Sales per day. Average ${money(mean)}. Highest ${money(data[peak])} on ${dateOf(peak)}.`}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => setAt(Math.min(data.length - 1, Math.max(0, shown + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: H }}
        onStartShouldSetResponder={() => true} onResponderGrant={(e) => pick(e.nativeEvent.locationX)} onResponderMove={(e) => pick(e.nativeEvent.locationX)}
      >
        {width > 0 && (
          <Svg width={width} height={H} pointerEvents="none">
            {data.map((v, i) => {
              const h = Math.max(2, (v / top) * (H - 4));
              return <Rect key={i} x={i * step + 1} y={H - h} width={Math.max(1, step - 2)} height={h} rx={2} fill={c.primary} opacity={i === shown ? 1 : 0.35} />;
            })}
          </Svg>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
        <Txt v="small" color="muted">{`Average ${money(mean)} a day`}</Txt>
        <Txt v="small" color="muted">{`Highest ${money(data[peak])}`}</Txt>
      </View>
    </Card>
  );
}

/** One share of a whole: name, count, percent and a bar. */
export function Share({ label, count, total, tone }: { label: string; count: number; total: number; tone: Tone }) {
  const { c, tone: T } = useTheme();
  const pct = total ? (count / total) * 100 : 0;
  return (
    <View accessible style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Txt v="small" style={{ flex: 1 }}>{label}</Txt>
        <Txt v="small" color="muted" num>{`${count.toLocaleString('en-IN')} · ${pct.toFixed(0)}%`}</Txt>
      </View>
      <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.sunken, overflow: 'hidden' }}>
        <View style={{ height: 8, width: `${pct}%`, borderRadius: radius.pill, backgroundColor: T(tone).fg }} />
      </View>
    </View>
  );
}
