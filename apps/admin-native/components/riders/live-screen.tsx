/**
 * Live riders, for a restaurant and for the platform: a map with a panel that is pulled up, and the same content as a
 * plain list. With TalkBack the list opens first. Positions are asked every 4 seconds, as on the website, and only while
 * this screen is in front.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { FlashList } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import type { CameraRef } from '@maplibre/maplibre-react-native';
import { RidersMap, type MapPlace, type MapRider } from '@/components/map/riders-map';
import { Button, Chips, Empty, IconButton, Row, Screen, SearchField, Sheet, Tap, Toggle, Txt, type IconName } from '@/components/ui';
import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { t } from '@/lib/i18n';
import { ageText, boundsOf, countRiders, filterRiders, type LatLng, type ListRider, type RiderFilter } from '@/lib/map-core';
import { useFleet, useRiderRoute, useSos, type Scope, type Sos, type WaitingOrder } from '@/lib/map-data';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { AssignSheet, type AssignJob } from './assign-sheet';
import { FoundCard, PlaceSearch, type Found } from './place-search';
import { RiderCard } from './rider-card';
import { SosBanner } from './sos';
import { STATE } from './parts';

/** Handle, counts and filters. */
const PEEK = 168;
const CONTROLS = 64;
/** The map takes no touch here, so a drag from the left opens the side menu. */
const EDGE = 28;
type Snap = 'low' | 'half' | 'full';

function MapButton({ icon, label, on, onPress }: { icon: IconName; label: string; on?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Tap onPress={onPress} accessibilityLabel={label} accessibilityState={{ selected: !!on }}
      style={{ width: TOUCH, height: TOUCH, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.primary : c.raised, borderWidth: 1, borderColor: on ? c.primary : c.border, elevation: 3 }}>
      <Ionicons name={icon} size={22} color={on ? c.onPrimary : c.text} />
    </Tap>
  );
}

function RiderRow({ rider: r, now, onPress }: { rider: ListRider; now: number; onPress: () => void }) {
  const { c, tone } = useTheme();
  const s = STATE[r.state];
  const k = tone(s.tone);
  const age = r.live ? `Position from ${ageText(r.live.at, now)}` : r.seenAt ? `Last contact ${ageText(r.seenAt, now)}` : r.last ? `Last place from ${ageText(r.last.at, now)}` : undefined;
  return (
    <Tap feel="select" onPress={onPress} accessibilityHint="Opens this rider"
      style={{ minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.lg }}>
      <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: k.bg, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={s.icon} size={22} color={k.fg} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="strong" translate="no">{r.name || 'Rider'}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
          <Txt v="small" style={{ color: k.fg }}>{s.text}</Txt>
          {age ? <Txt v="small" color="muted">{age}</Txt> : null}
        </View>
        {r.reason ? <Txt v="small" color="warning">{r.reason.text}</Txt> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.muted} />
    </Tap>
  );
}

export function LiveScreen({ scope }: { scope: Scope }) {
  const { c } = useTheme();
  const router = useRouter();
  const focused = useIsFocused();
  const still = useReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  const params = useLocalSearchParams<{ rider?: string; t?: string }>();
  const [layers, setLayers] = useState({ zones: false, busy: false, last: false });
  const { live, extras, last, riders, now, applications, reloadAll } = useFleet(scope, layers.last);
  const sos = useSos(scope);

  const [view, setView] = useState<'map' | 'list'>('map');
  const [chosenId, setChosen] = useState<string | null>(params.rider ?? null);
  const [following, setFollowing] = useState(false);
  const [trailOn, setTrailOn] = useState(false);
  const [trail, setTrail] = useState<{ of: string; line: LatLng[] } | null>(null);
  const [filter, setFilter] = useState<RiderFilter>('all');
  const [q, setQ] = useState('');
  const [job, setJob] = useState<AssignJob | null>(null);
  const [orders, setOrders] = useState(false);
  const [sheet, setSheet] = useState<'layers' | 'search' | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const center = useRef<LatLng | null>(null);
  const [snap, setSnap] = useState<Snap>('low');
  const [box, setBox] = useState(Math.round(windowHeight * 0.7));
  const camera = useRef<CameraRef>(null);

  useEffect(() => { void AccessibilityInfo.isScreenReaderEnabled().then((on) => { if (on) setView('list'); }); }, []);

  const chosen = riders.find((r) => r.id === chosenId) ?? null;
  const at = chosen?.live ?? null;
  const route = useRiderRoute(at);
  const waiting = extras.data?.waitingOrders ?? [];

  // The map has its own controls where the floating button would be.
  useQuickActions(view === 'map' ? null : scope === 'r'
    ? [{ icon: 'people', label: 'My riders', onPress: () => router.push('/r/riders/mine' as never) }, { icon: 'git-branch', label: 'How orders find a rider', onPress: () => router.push('/r/riders/dispatch' as never) }, { icon: 'shield', label: 'Rider safety', onPress: () => router.push('/r/riders/sos' as never) }]
    : [{ icon: 'people', label: 'All riders', onPress: () => router.push('/p/riders' as never) }, { icon: 'shield', label: 'SOS alerts', onPress: () => router.push('/p/riders/sos' as never) }]);

  // ── Panel ──
  const tops = useMemo<Record<Snap, number>>(() => ({ low: box - PEEK, half: Math.round(box * 0.46), full: CONTROLS }), [box]);
  const top = useSharedValue(box - PEEK);
  const from = useSharedValue(0);
  const settle = useCallback((to: Snap) => {
    setSnap(to);
    top.set(still ? withTiming(tops[to], { duration: 0 }) : withSpring(tops[to], { duration: 260, dampingRatio: 1 }));
  }, [still, top, tops]);
  useEffect(() => { top.set(tops[snap]); }, [tops]); // eslint-disable-line react-hooks/exhaustive-deps -- only a new size of the screen moves it without a hand
  const drop = (y: number, speed: number) => {
    const end = y + speed * 0.15;
    const to = (Object.keys(tops) as Snap[]).reduce((a, b) => (Math.abs(tops[b] - end) < Math.abs(tops[a] - end) ? b : a));
    if (to !== snap) haptic.select();
    settle(to);
  };
  const { low, full } = tops;
  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    failOffsetX: [-24, 24],
    onActivate: () => { 'worklet'; from.set(top.get()); },
    onUpdate: (e) => { 'worklet'; top.set(Math.max(full, Math.min(low, from.get() + e.translationY))); },
    onDeactivate: (e) => { 'worklet'; scheduleOnRN(drop, top.get(), e.velocityY); },
  });
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: top.get() - CONTROLS }] }));

  // ── Camera ──
  const padding = useMemo(() => ({ top: 56, right: 40, bottom: Math.min(box * 0.6, box - tops[snap === 'full' ? 'half' : snap] + CONTROLS), left: 40 }), [box, tops, snap]);
  const ms = still ? 0 : 500;
  const fit = (points: LatLng[]) => { const bounds = boundsOf(points); setFollowing(false); if (bounds) camera.current?.fitBounds(bounds, { padding, duration: ms }); };
  const branches = extras.data?.branches ?? [];
  const ridersAt = riders.flatMap((r) => (r.live ? [{ lat: r.live.lat, lng: r.live.lng }] : []));
  const waitingAt = waiting.flatMap((o) => (o.pickup ? [o.pickup] : []));
  // The platform has restaurants in many towns: what moves matters first there.
  const everything = scope === 'r' ? [...branches, ...ridersAt, ...waitingAt] : ridersAt.length + waitingAt.length ? [...ridersAt, ...waitingAt] : branches;

  const choose = (id: string) => {
    setChosen(id);
    setTrailOn(false);
    setFollowing(false);
    if (view === 'map') settle('half');
    const x = riders.find((y) => y.id === id);
    const r = x?.live ?? x?.last;
    if (r) camera.current?.fitBounds(boundsOf('dest' in r && r.dest ? [r, r.dest] : [r])!, { padding: { ...padding, bottom: box - tops.half + CONTROLS }, duration: ms });
  };
  // Another screen asked for a rider ("Show on the map"); `t` tells two such requests for the same rider apart.
  const wanted = params.rider ? `${params.rider}:${params.t}` : null;
  const [seenWanted, setSeenWanted] = useState(wanted);
  if (wanted !== seenWanted) { setSeenWanted(wanted); if (params.rider) { setChosen(params.rider); setView('map'); } }
  const help = sos.active.find((a) => a.riderId === chosenId);
  const spot: LatLng | null = at ?? (help && help.lat !== null && help.lng !== null ? { lat: help.lat, lng: help.lng } : null);
  const moved = useRef<string | null>(null);
  useEffect(() => {
    if (!wanted || !spot || chosenId !== params.rider || moved.current === wanted || !camera.current) return;
    moved.current = wanted;
    camera.current.easeTo({ center: [spot.lng, spot.lat], zoom: 15, padding, duration: 0 });
  });

  const follow = following && at;
  useEffect(() => {
    if (follow) camera.current?.easeTo({ center: [follow.lng, follow.lat], zoom: 15.5, padding, duration: still ? 0 : 900 });
  }, [follow && follow.lat, follow && follow.lng, padding, still]); // eslint-disable-line react-hooks/exhaustive-deps -- by place: each answer is a new object

  useEffect(() => {
    if (!trailOn || !chosenId) return;
    let on = true;
    api<{ lat: number; lng: number }[]>(`/api/platform/riders/${chosenId}/recent-pings?limit=50`).then((p) => { if (on) setTrail({ of: chosenId, line: p.map(({ lat, lng }) => ({ lat, lng })) }); }).catch(() => { if (on) setTrailOn(false); });
    return () => { on = false; };
  }, [trailOn, chosenId, at?.status, at?.orderId]);

  const openOrder = (o: WaitingOrder) => {
    setOrders(false);
    if (scope === 'r') setJob({ orderId: o.id, code: o.code, move: false });
    else router.push(`/p/orders/${o.id}` as never);
  };
  const showFound = (f: Found) => {
    setSheet(null);
    setFound(f);
    setChosen(null);
    setFollowing(false);
    settle('half');
    camera.current?.easeTo({ center: [f.lng, f.lat], zoom: 15, padding: { ...padding, bottom: box - tops.half + CONTROLS }, duration: ms });
  };
  const showSos = (a: Sos) => {
    setView('map');
    setChosen(a.riderId);
    settle('low');
    if (a.lat !== null && a.lng !== null) camera.current?.easeTo({ center: [a.lng, a.lat], zoom: 16, padding, duration: ms });
  };

  // ── What the map draws ──
  const first = spot ? [spot] : everything;
  const alarmed = new Set(sos.active.map((a) => a.riderId));
  const mapRiders: MapRider[] = riders.flatMap((r) => (r.live ? [{ id: r.id, name: r.name, lat: r.live.lat, lng: r.live.lng, state: r.state as MapRider['state'], sos: alarmed.has(r.id) }] : []));
  const drops = live.data?.customers ?? [];
  const zones = extras.data?.zones ?? [];
  const places: MapPlace[] = [
    ...riders.flatMap((r) => (r.last ? [{ kind: 'last' as const, id: r.id, name: `${r.name}\n${t('Off duty')}, ${t(ageText(r.last.at, now))}`, lat: r.last.lat, lng: r.last.lng }] : [])),
    ...branches.map((b) => ({ kind: 'restaurant' as const, id: b.id, name: b.name, lat: b.lat, lng: b.lng })),
    ...drops.map((d) => ({ kind: 'drop' as const, id: d.id, name: d.name ?? '', lat: d.lat, lng: d.lng })),
    ...waiting.flatMap((o) => (o.pickup ? [{ kind: 'order' as const, id: o.id, name: o.code, ...o.pickup }] : [])),
    ...sos.active.flatMap((a) => (a.lat !== null && a.lng !== null ? [{ kind: 'sos' as const, id: a.riderId, name: a.rider.name ?? 'SOS', lat: a.lat, lng: a.lng }] : [])),
    ...(found ? [{ kind: 'found' as const, id: 'found', name: found.label, lat: found.lat, lng: found.lng }] : []),
  ];
  const onPlace = (p: MapPlace) => {
    const order = p.kind === 'order' && waiting.find((o) => o.id === p.id);
    const carrier = p.kind === 'sos' || p.kind === 'last' ? p.id : p.kind === 'drop' ? riders.find((r) => r.live?.orderId === p.id)?.id : undefined;
    if (order) openOrder(order);
    else if (carrier) choose(carrier);
    else if (p.kind === 'found') { setChosen(null); settle('half'); }
    else { setFollowing(false); camera.current?.easeTo({ center: [p.lng, p.lat], zoom: 16, padding, duration: ms }); }
  };

  // ── Content of the panel and of the list view ──
  const shown = filterRiders(riders, filter, q);
  const chips: { id: RiderFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: countRiders(riders, 'all') },
    { id: 'busy', label: 'On an order', count: countRiders(riders, 'busy') },
    { id: 'free', label: scope === 'r' ? 'On duty' : 'No order', count: countRiders(riders, 'free') },
    { id: 'signal', label: 'No fresh position', count: countRiders(riders, 'signal') },
    { id: 'off', label: 'Off duty', count: countRiders(riders, 'off') },
  ];
  const waitingLine = waiting.length > 0 && (
    <View style={{ paddingHorizontal: space.lg }}>
      <Button kind="danger" icon="bag-handle" title={waiting.length === 1 ? '1 order waits for a rider' : `${waiting.length} orders wait for a rider`} onPress={() => setOrders(true)} />
    </View>
  );
  const pad = view === 'map' ? tops[snap] - CONTROLS + space.xxl : QUICK_SPACE;
  const list = (
    <FlashList data={shown} onScroll={view === 'list' ? onQuickScroll : undefined} keyExtractor={(r) => r.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: pad }}
      ListHeaderComponent={<View style={{ gap: space.md, paddingBottom: space.sm }}>{waitingLine}{extras.error && !extras.data ? <Txt color="warning" style={{ paddingHorizontal: space.lg }}>Restaurants and waiting orders did not load. We keep trying.</Txt> : null}<View style={{ paddingHorizontal: space.lg }}><SearchField value={q} onChangeText={setQ} placeholder="Search name, phone or plate" /></View></View>}
      renderItem={({ item }) => <RiderRow rider={item} now={now} onPress={() => choose(item.id)} />}
      ListEmptyComponent={riders.length
        ? <Empty icon="search" title="Nobody here" body="Choose another filter or clear the search." />
        : <Empty icon="bicycle-outline" title="No riders now" body={scope === 'r' ? 'A rider appears here while bringing one of your orders. Your own riders are always in this list.' : 'Riders appear here when they go on duty.'} />} />
  );
  const card = chosenId && (
    chosen
      ? <Animated.View key={chosen.id} entering={FadeIn.duration(180)}><RiderCard rider={chosen} scope={scope} now={now} route={route} following={following} trail={trailOn} waiting={waiting.length}
          onFollow={() => { setFollowing(!following); setView('map'); if (!following) settle('low'); }} onTrail={setTrailOn} onMove={setJob} onGive={() => setOrders(true)} onClose={() => { setChosen(null); setFollowing(false); setTrailOn(false); }} /></Animated.View>
      : <Empty icon="bicycle-outline" title="This rider is not on the map now" body="The order ended, or the rider went off duty." action={<Button kind="outline" title="Back to all riders" onPress={() => setChosen(null)} />} />
  );

  return (
    <Screen title={scope === 'r' ? 'Riders' : 'Live map'} scroll={false} load={live}
      right={<>
        <IconButton icon={view === 'map' ? 'list' : 'map-outline'} label={view === 'map' ? 'Show as a list' : 'Show the map'} onPress={() => setView(view === 'map' ? 'list' : 'map')} />
        <IconButton icon="people-outline" label={scope === 'r' ? 'My riders' : 'All riders'} dot={applications > 0} onPress={() => router.push((scope === 'r' ? '/r/riders/mine' : '/p/riders') as never)} />
      </>}
      top={sos.active.length ? <SosBanner active={sos.active} scope={scope} at={sos.load.at} onDone={() => void sos.load.reload()} onMap={showSos} /> : undefined}>
      {view === 'list' ? (
        <View style={{ flex: 1, gap: space.sm }}>
          <Chips items={chips} value={filter} onChange={setFilter} />
          {list}
          <Sheet open={!!chosenId && focused && !job && !orders} onClose={() => setChosen(null)} title="Rider">{card}</Sheet>
        </View>
      ) : (
        <GestureHandlerRootView style={{ flex: 1, overflow: 'hidden' }} onLayout={(e: LayoutChangeEvent) => setBox(Math.round(e.nativeEvent.layout.height))}>
          {extras.data || extras.error
            ? <RidersMap camera={camera} start={first.length ? { bounds: boundsOf(first)!, padding } : null} riders={mapRiders} chosenId={chosenId} places={places} zones={layers.zones ? zones : []} busy={layers.busy ? [...drops, ...waiting.flatMap((o) => (o.drop ? [o.drop] : []))] : []} route={route} trail={trailOn && trail?.of === chosenId ? trail.line : null} onRider={choose} onPlace={onPlace} onHand={() => setFollowing(false)} onMoved={(p) => { center.current = p; }} />
            : <View style={{ flex: 1, backgroundColor: c.sunken }} />}
          <View collapsable={false} importantForAccessibility="no" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: EDGE }} />
          <Animated.View pointerEvents="box-none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, height: box }, slide]}>
            <View pointerEvents="box-none" style={{ height: CONTROLS, flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm, paddingHorizontal: space.lg }}>
              <MapButton icon="search" label="Find a place" on={!!found} onPress={() => setSheet('search')} />
              <MapButton icon="layers" label="Layers" on={layers.zones || layers.busy || layers.last} onPress={() => setSheet('layers')} />
              {at && <MapButton icon="locate" label={following ? 'Stop following' : 'Follow this rider'} on={following} onPress={() => setFollowing(!following)} />}
              {scope === 'r' && branches.length > 0 && <MapButton icon="restaurant" label="Show my restaurant" onPress={() => fit(branches)} />}
              <MapButton icon="scan" label="Show everything" onPress={() => fit(everything)} />
            </View>
            <View style={{ flex: 1, backgroundColor: c.raised, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: c.border, elevation: 8 }}>
              <GestureDetector gesture={pan}>
                <View accessible accessibilityRole="adjustable" accessibilityLabel="Panel with the riders" accessibilityActions={[{ name: 'increment', label: 'Larger' }, { name: 'decrement', label: 'Smaller' }]}
                  onAccessibilityAction={(e) => settle(e.nativeEvent.actionName === 'increment' ? (snap === 'low' ? 'half' : 'full') : snap === 'full' ? 'half' : 'low')}
                  style={{ alignItems: 'center', justifyContent: 'center', height: TOUCH }}>
                  <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: c.muted, opacity: 0.6 }} />
                </View>
              </GestureDetector>
              {chosenId || found
                ? <Animated.ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: pad }}>{chosenId ? card : found && <FoundCard place={found} riders={riders} onRider={choose} onClose={() => setFound(null)} />}</Animated.ScrollView>
                : <><Chips items={chips} value={filter} onChange={(f) => { setFilter(f); if (snap === 'low') settle('half'); }} /><View style={{ flex: 1, paddingTop: space.md }}>{list}</View></>}
            </View>
          </Animated.View>
        </GestureHandlerRootView>
      )}
      <Sheet open={orders} onClose={() => setOrders(false)} title="Orders that wait for a rider">
        {waiting.map((o) => <Row key={o.id} raw icon="bag-handle" tone="danger" title={o.code} sub={o.branchName} onPress={() => openOrder(o)} />)}
        {!waiting.length && <Empty title="No order waits" />}
      </Sheet>
      <Sheet open={sheet === 'layers'} onClose={() => setSheet(null)} title="Layers">
        <Toggle title="Delivery zones" sub={extras.data && !zones.length ? 'No zone is drawn yet.' : 'The area each restaurant delivers to.'} disabled={!zones.length} value={layers.zones} onChange={(zones) => setLayers({ ...layers, zones })} />
        <Toggle title="Busy areas" sub="Where orders go now. Darker means more orders on the road or waiting." value={layers.busy} onChange={(busy) => setLayers({ ...layers, busy })} />
        {scope === 'p' && <Toggle title="Last places of off-duty riders" sub={last.error && !last.data ? 'The last places did not load. We keep trying.' : 'A hollow grey mark with its age. The rider may be somewhere else now.'} value={layers.last} onChange={(on) => setLayers({ ...layers, last: on })} />}
      </Sheet>
      {sheet === 'search' && <PlaceSearch near={() => center.current} onClose={() => setSheet(null)} onPick={showFound} />}
      {job && <AssignSheet job={job} onClose={() => setJob(null)} onDone={reloadAll} />}
    </Screen>
  );
}
