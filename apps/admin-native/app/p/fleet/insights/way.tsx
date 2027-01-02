import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FleetMap, type Spot } from '@/components/fleet/map';
import { Segments } from '@/components/menu/parts';
import { Fact } from '@/components/riders/parts';
import { useQuickActions } from '@/components/shell';
import { Empty, IconButton, Row, Screen, Txt, type IconName } from '@/components/ui';
import { gapAfter, metres, pointAt, spanText, splitAtGaps, type WayPoint } from '@/lib/fleet';
import { clock } from '@/lib/format';
import type { LatLng } from '@/lib/map-core';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Way {
  kind: 'delivery' | 'shift'; orderCode?: string; pickup: LatLng | null; drop: LatLng | null; points: WayPoint[]; gaps: [number, number][];
  marks: { t: number; kind: 'ACCEPTED' | 'PICKED_UP' | 'DELIVERED'; orderCode: string }[];
  summary: { pointCount: number; distanceM: number; durationSec: number; movingSec: number; maxGapSec: number };
}
const MARK: Record<Way['marks'][number]['kind'], { text: string; icon: IconName }> = { ACCEPTED: { text: 'Accepted', icon: 'thumbs-up' }, PICKED_UP: { text: 'Picked up', icon: 'bag-handle' }, DELIVERED: { text: 'Delivered', icon: 'checkmark-circle' } };
const NO_POINTS: WayPoint[] = [];
const timeOf = (t: number) => clock(new Date(t));

/** Plays the way that a rider took: one delivery, or the last 12 hours on duty. */
export default function RiderWay() {
  const { id, assignment } = useLocalSearchParams<{ id: string; assignment?: string }>();
  const inset = useSafeAreaInsets();
  const [span] = useState(() => { const to = Date.now(); return `from=${new Date(to - 12 * 3_600_000).toISOString()}&to=${new Date(to).toISOString()}`; });
  const load = useLoad<Way>(`/api/platform/riders/${id}/insights/path?${assignment ? `assignmentId=${assignment}` : span}`);
  const d = load.data;
  const points = d?.points ?? NO_POINTS;
  const last = Math.max(0, points.length - 1);
  const [index, setIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  // Opens at the end: the whole way, and where it went.
  const i = Math.min(index ?? last, last);
  const moving = playing && i < last;
  useQuickActions(null);

  useEffect(() => {
    if (!moving) return;
    const step = Math.max(1, Math.round(points.length / 300));
    const timer = setInterval(() => setIndex((x) => Math.min(last, (x ?? last) + step)), 160 / speed);
    return () => clearInterval(timer);
  }, [moving, points.length, last, speed]);

  const way = useMemo(() => splitAtGaps(points, d?.gaps ?? []), [points, d]);
  const marks = useMemo(() => (points.length ? d?.marks ?? [] : []).map((m) => ({ ...m, index: pointAt(points, m.t) })), [points, d]);
  const spots = useMemo<Spot[]>(() => [
    ...(d?.pickup ? [{ ...d.pickup, name: '', kind: 'start' as const }] : []), ...(d?.drop ? [{ ...d.drop, name: '', kind: 'end' as const }] : []),
    ...marks.map((m) => ({ lat: points[m.index].lat, lng: points[m.index].lng, name: m.orderCode, kind: 'mark' as const })),
  ], [d, marks, points]);
  const at = points[i] as WayPoint | undefined;
  const gap = d && gapAfter(points, i, d.gaps);
  const jump = (x: number) => { setPlaying(false); setIndex(x); };
  const play = () => { if (moving) return setPlaying(false); if (i >= last) setIndex(0); setPlaying(true); };

  return (
    <Screen back title={assignment ? 'Way of this delivery' : 'Way of the last 12 hours'} sub={d?.orderCode} load={load} scroll={false}>
      {d && points.length < 2 ? <Empty icon="footsteps-outline" title="No positions were recorded" /> : d && at ? (
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1, minHeight: 200 }}><FleetMap way={way} spots={spots} cursor={at} /></View>
          <ScrollView style={{ maxHeight: '58%' }} contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xl + inset.bottom }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <IconButton icon={moving ? 'pause' : 'play'} label={moving ? 'Stop playing' : 'Play the way'} onPress={play} />
              <Track value={i} max={last} text={timeOf(at.t)} onChange={jump} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm }}>
              <Txt v="strong" num>{timeOf(at.t)}</Txt>
              {at.speedKph !== null && <Txt num color="muted">{`${Math.round(at.speedKph)} km/h`}</Txt>}
            </View>
            {gap && <Txt v="small" color="warning">{`No position for ${spanText(gap[1] - gap[0])} from here`}</Txt>}
            <Segments label="Speed" value={speed} options={[1, 2, 4].map((x) => ({ id: x, label: `${x}×` }))} onChange={setSpeed} />
            {marks.map((m) => <Row key={`${m.kind}${m.t}`} icon={MARK[m.kind].icon} tone="info" title={MARK[m.kind].text} sub={`${timeOf(m.t)}, ${m.orderCode}`} onPress={() => jump(m.index)} />)}
            <Fact label="Distance">{metres(d.summary.distanceM)}</Fact>
            <Fact label="Time">{spanText(d.summary.durationSec * 1000)}</Fact>
            <Fact label="Time moving">{spanText(d.summary.movingSec * 1000)}</Fact>
            <Fact label="Longest time without a position">{spanText(d.summary.maxGapSec * 1000)}</Fact>
            <Fact label="Positions">{String(d.summary.pointCount)}</Fact>
            <Txt v="small" color="muted">Dashed line: no signal, so the way between is not known.</Txt>
          </ScrollView>
        </View>
      ) : null}
    </Screen>
  );
}

/** Press or slide to a moment of the way. */
function Track({ value, max, text, onChange }: { value: number; max: number; text: string; onChange: (v: number) => void }) {
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  const to = (x: number) => { if (width) onChange(Math.round(Math.min(1, Math.max(0, x / width)) * max)); };
  const step = Math.max(1, Math.round(max / 20));
  const part = max ? value / max : 0;
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel="Moment of the way" accessibilityValue={{ text }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(Math.min(max, Math.max(0, value + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false} onResponderGrant={(e) => to(e.nativeEvent.locationX)} onResponderMove={(e) => to(e.nativeEvent.locationX)}
      style={{ flex: 1, height: TOUCH, justifyContent: 'center' }}>
      <View pointerEvents="none" style={{ height: 6, borderRadius: radius.pill, backgroundColor: c.border }}><View style={{ width: `${part * 100}%`, height: 6, borderRadius: radius.pill, backgroundColor: c.primary }} /></View>
      <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(0, part * width - 10), width: 20, height: 20, borderRadius: 10, backgroundColor: c.primary }} />
    </View>
  );
}
