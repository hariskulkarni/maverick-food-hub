import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Wrap } from '@/components/people/parts';
import { useKept } from '@/components/platform/hooks';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { count, ms, pct, routeErrorTone, slowTone } from '@/components/system/rules';
import { RangeChips, Speed, Tiles, Traffic, useWatch, useWatchActions, type Point } from '@/components/system/watch';
import { Badge, Card, Chips, Empty, Screen, SearchField, StatTile, Txt } from '@/components/ui';
import { space, useTheme } from '@/lib/theme';

interface Stat { route: string; method: string; count: number; rpm: number; s5xx: number; s401: number; s403: number; s429: number; errorRate: number; clientErrorRate: number; p50: number | null; p95: number | null; p99: number | null; maxMs: number }
interface Answer { routes: Stat[] | null; series: Point[] }
type Kind = 'API' | 'PAGE';
type Sort = 'count' | 'errorRate' | 'clientErrorRate' | 'p95' | 'p99';

/** All routes, or with `route` and `method` in the address one of them. */
export default function Requests() {
  const p = useLocalSearchParams<{ kind?: Kind; route?: string; method?: string }>();
  return p.route && p.method ? <One route={p.route} method={p.method} kind={p.kind ?? 'API'} /> : <All />;
}

function All() {
  const { c } = useTheme();
  const router = useRouter();
  const [kind, setKind] = useState<Kind>('API');
  const [sort, setSort] = useState<Sort>('count');
  const [text, setText] = useState('');
  const load = useKept(useWatch<Answer>(`api?range={range}&kind=${kind}`));
  useWatchActions();
  const q = text.trim().toLowerCase();
  const rows = (load.data?.routes ?? []).filter((r) => !q || r.route.toLowerCase().includes(q)).sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1)).slice(0, 200);
  return (
    <Screen title="Requests and speed" back load={load} scroll={false}
      top={<>
        <RangeChips />
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Find a route" /></View>
        <Chips<Kind> value={kind} onChange={setKind} items={[{ id: 'API', label: 'Routes' }, { id: 'PAGE', label: 'Pages' }]} />
        <Chips<Sort> value={sort} onChange={setSort} items={[{ id: 'count', label: 'Most used' }, { id: 'errorRate', label: 'Most failed' }, { id: 'clientErrorRate', label: 'Most refused' }, { id: 'p95', label: 'Slowest (P95)' }, { id: 'p99', label: 'Slowest (P99)' }]} />
      </>}>
      <FlashList data={rows} keyExtractor={(r) => `${r.method} ${r.route}`} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={!q && load.data ? <View style={{ gap: space.md, paddingBottom: space.md }}><Traffic data={load.data.series} /><Speed data={load.data.series} /></View> : null}
        ListEmptyComponent={<Empty icon="speedometer-outline" title="No requests here" body="Choose a longer time, or search for something else." />}
        ListFooterComponent={rows.length ? <Txt v="small" color="muted" style={{ paddingTop: space.md }}>The times are close estimates, within a quarter.</Txt> : null}
        renderItem={({ item: r }) => (
          <Card onPress={() => router.push({ pathname: '/p/system/observability/api', params: { route: r.route, method: r.method, kind } })} label={`${r.method} ${r.route}`}>
            <Txt v="strong" translate="no">{`${r.method} ${r.route}`}</Txt>
            <Wrap>
              <Badge text={`${count(r.count)} requests`} />
              <Badge text={`${pct(r.errorRate)} failed`} tone={routeErrorTone(r.errorRate)} icon={r.errorRate > 0 ? 'alert-circle' : 'checkmark-circle'} />
              <Badge text={`${pct(r.clientErrorRate)} refused`} />
            </Wrap>
            <Txt v="small" color={slowTone(r.p95) === 'warning' ? 'warning' : 'muted'}>{`P50 ${ms(r.p50)}, P95 ${ms(r.p95)}, P99 ${ms(r.p99)}`}</Txt>
          </Card>
        )} />
    </Screen>
  );
}

function One({ route, method, kind }: { route: string; method: string; kind: Kind }) {
  const list = useWatch<Answer>(`api?range={range}&kind=${kind}`);
  const load = useWatch<Answer>(`api?range={range}&route=${encodeURIComponent(route)}&method=${method}`);
  useWatchActions();
  const r = list.data?.routes?.find((x) => x.route === route && x.method === method);
  return (
    <Screen title="One route" back load={load} top={<RangeChips />}>
      <Txt v="heading" translate="no" selectable>{`${method} ${route}`}</Txt>
      {r && (
        <Tiles>
          <StatTile label="Requests" value={count(r.count)} sub={`${r.rpm} a minute`} />
          <StatTile label="Failed (5xx)" value={pct(r.errorRate, 2)} sub={`${r.s5xx} errors`} icon={r.errorRate > 0 ? 'warning' : 'checkmark-circle'} tone={routeErrorTone(r.errorRate)} />
          <StatTile label="Refused (4xx)" value={pct(r.clientErrorRate)} sub={`401: ${r.s401}, 403: ${r.s403}, 429: ${r.s429}`} />
          <StatTile label="P50" value={ms(r.p50)} /><StatTile label="P95" value={ms(r.p95)} tone={slowTone(r.p95)} /><StatTile label="P99" value={ms(r.p99)} />
          <StatTile label="Slowest" value={ms(r.maxMs)} />
        </Tiles>
      )}
      {load.data && <><Traffic data={load.data.series} /><Speed data={load.data.series} /></>}
    </Screen>
  );
}
