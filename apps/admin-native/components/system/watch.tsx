/** What the observability screens share: the time range, the refresh, the frame, a state and a chart. */
import { useState, type ComponentProps, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useQuickActions } from '@/components/shell';
import { Badge, Card, Chips, Screen, Txt, type IconName } from '@/components/ui';
import { Head } from '@/components/people/parts';
import type { QuickAction } from '@/lib/shell-state';
import { dayClock } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { createStore } from '@/lib/store';
import { space, useTheme, type Tone } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { count, ms, RANGES, stateOf, type Range } from './rules';

export const OBS = '/api/platform/observability';
const range = createStore<Range>('1h');
const auto = createStore(true);
export const useRange = range.useValue;

/** `{range}` in the path follows the chosen time. New numbers every 30 seconds, as on the website. */
export function useWatch<T>(path: string | null) {
  const r = range.useValue();
  const on = auto.useValue();
  return useLoad<T>(path && `${OBS}/${path.replace('{range}', r)}`, { everyMs: on ? 30_000 : undefined });
}
/** The refresh switch is part of the quick actions of every one of these screens. */
export function useWatchActions(own: QuickAction[] = []) {
  const on = auto.useValue();
  useQuickActions([...own, { icon: on ? 'pause' : 'play', label: on ? 'Stop refreshing by itself' : 'Refresh every 30 seconds', onPress: () => auto.set(!on) }]);
}
export const RangeChips = () => <Chips value={range.useValue()} onChange={range.set} items={RANGES} />;

export function Watch({ title, load, ranged = true, footer, children }: { title: string; load: NonNullable<ComponentProps<typeof Screen>['load']>; ranged?: boolean; footer?: ReactNode; children: ReactNode }) {
  return <Screen title={title} back load={load} footer={footer} top={ranged ? <RangeChips /> : undefined}>{load.data ? children : null}</Screen>;
}

const ICON: Record<Tone, IconName> = { success: 'checkmark-circle', warning: 'warning', danger: 'alert-circle', neutral: 'help-circle', info: 'information-circle', primary: 'information-circle' };
export const State = ({ status, label }: { status: string; label?: string }) => { const s = stateOf(status); return <Badge text={label ?? s.label} tone={s.tone} icon={ICON[s.tone]} />; };
export const Tiles = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{children}</View>;
export const Nothing = ({ children }: { children: string }) => <Txt color="muted">{children}</Txt>;
/** A count at the end of a line whose text may be long. */
export const Line = ({ text, value, sub, tone, raw = true }: { text: string; value: string; sub?: string; tone?: 'danger' | 'warning'; raw?: boolean }) => (
  <View accessible style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.sm }}>
    <View style={{ flex: 1 }}><Txt translate={raw ? 'no' : undefined}>{text}</Txt>{sub ? <Txt v="small" color="muted">{sub}</Txt> : null}</View>
    <Txt v="strong" num color={tone}>{value}</Txt>
  </View>
);

const H = 120;
export interface Series { label: string; values: (number | null)[]; tone: Tone }
/** Numbers over time. Press or slide to read a moment; the words under it say each number, so colour does not carry it alone. */
export function Chart({ title, times, series, lines, format, empty }: { title: string; times: string[]; series: Series[]; /** Lines instead of bars in front of each other. */ lines?: boolean; format: (v: number | null) => string; empty: string }) {
  const { c, tone: T } = useTheme();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const n = times.length;
  if (!n || !series.some((s) => s.values.some((v) => v !== null))) return <Card><Head>{title}</Head><Nothing>{empty}</Nothing></Card>;
  const at = Math.min(picked ?? n - 1, n - 1);
  const top = Math.max(...series.flatMap((s) => s.values.map((v) => v ?? 0)), 1);
  const step = width / n;
  const y = (v: number) => H - 2 - (v / top) * (H - 6);
  const pick = (x: number) => {
    const i = Math.min(n - 1, Math.max(0, Math.floor(x / step)));
    if (width && i !== at) { haptic.select(); setPicked(i); }
  };
  const path = (values: (number | null)[]) => values.reduce((d, v, i) => (v === null ? d : `${d}${d ? 'L' : 'M'}${(i + 0.5) * step},${y(v)}`), '');
  return (
    <Card>
      <Head>{title}</Head>
      <View accessible accessibilityLiveRegion="polite" style={{ gap: 2 }}>
        <Txt v="small" color="muted">{dayClock(times[at]!)}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
          {series.map((s) => (
            <View key={s.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: T(s.tone).fg }} />
              <Txt v="small">{s.label}</Txt><Txt v="strong" num>{format(s.values[at] ?? null)}</Txt>
            </View>
          ))}
        </View>
      </View>
      <View accessible accessibilityRole="adjustable" accessibilityLabel={title} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => setPicked(Math.min(n - 1, Math.max(0, at + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: H }}
        onStartShouldSetResponder={() => true} onResponderGrant={(e) => pick(e.nativeEvent.locationX)} onResponderMove={(e) => pick(e.nativeEvent.locationX)}>
        {width > 0 && (
          <Svg width={width} height={H} pointerEvents="none">
            <Rect x={at * step} y={0} width={Math.max(2, step)} height={H} fill={c.sunken} />
            {series.map((s) => lines
              ? <Path key={s.label} d={path(s.values)} fill="none" stroke={T(s.tone).fg} strokeWidth={2} strokeLinejoin="round" />
              : s.values.map((v, i) => (v ? <Rect key={`${s.label}${i}`} x={i * step + 0.5} y={y(v)} width={Math.max(1, step - 1)} height={H - y(v)} fill={T(s.tone).fg} opacity={i === at ? 1 : 0.6} /> : null)))}
          </Svg>
        )}
      </View>
      <Txt v="small" color="muted">{`Highest ${format(top)}`}</Txt>
    </Card>
  );
}

export interface Point { t: string; count: number; s4xx: number; s5xx: number; p50: number | null; p95: number | null; p99: number | null }

export const Traffic = ({ data }: { data: Point[] }) => (
  <Chart title="Requests and errors" times={data.map((p) => p.t)} format={count} empty="No requests in this time."
    series={[{ label: 'Requests', values: data.map((p) => p.count), tone: 'primary' }, { label: 'Refused (4xx)', values: data.map((p) => p.s4xx), tone: 'warning' }, { label: 'Failed (5xx)', values: data.map((p) => p.s5xx), tone: 'danger' }]} />
);
export const Speed = ({ data }: { data: Point[] }) => (
  <Chart lines title="How long answers take" times={data.map((p) => p.t)} format={ms} empty="No times measured here yet."
    series={[{ label: 'Half of them (P50)', values: data.map((p) => p.p50), tone: 'success' }, { label: '95 of 100 (P95)', values: data.map((p) => p.p95), tone: 'warning' }, { label: '99 of 100 (P99)', values: data.map((p) => p.p99), tone: 'danger' }]} />
);
