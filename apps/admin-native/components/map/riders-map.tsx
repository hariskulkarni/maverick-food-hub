/**
 * The riders map: MapLibre with the free OpenFreeMap tiles. Drawn with map layers, not views, so a hundred riders stay
 * smooth. Nothing here is for TalkBack: the list beside it holds the same riders, orders and actions.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';
import { Camera, GeoJSONSource, Images, Layer, Map, type CameraRef, type GeoJSONSourceRef, type SymbolLayerSpecification } from '@maplibre/maplibre-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { between, headingOf, kmBetween, zoneRing, type Bounds, type LatLng, type PinState, type Zone } from '@/lib/map-core';
import { useMapStyle } from '@/lib/map-style';
import { space, useTheme, type Palette } from '@/lib/theme';

export interface MapRider extends LatLng { id: string; name: string; state: PinState; sos: boolean }
export interface MapPlace extends LatLng { /** last: where an off-duty rider was. found: a searched place. */ kind: 'restaurant' | 'drop' | 'order' | 'sos' | 'last' | 'found'; id: string; name: string }

const ICONS = {
  light: {
    free: require('./icons/free-light.png'), busy: require('./icons/busy-light.png'), late: require('./icons/late-light.png'), lost: require('./icons/lost-light.png'), sos: require('./icons/sos-light.png'),
    restaurant: require('./icons/restaurant-light.png'), drop: require('./icons/drop-light.png'), order: require('./icons/order-light.png'), heading: require('./icons/heading-light.png'), last: require('./icons/last-light.png'), found: require('./icons/found-light.png'),
  },
  dark: {
    free: require('./icons/free-dark.png'), busy: require('./icons/busy-dark.png'), late: require('./icons/late-dark.png'), lost: require('./icons/lost-dark.png'), sos: require('./icons/sos-dark.png'),
    restaurant: require('./icons/restaurant-dark.png'), drop: require('./icons/drop-dark.png'), order: require('./icons/order-dark.png'), heading: require('./icons/heading-dark.png'), last: require('./icons/last-dark.png'), found: require('./icons/found-dark.png'),
  },
};
const COLOR: Record<PinState | MapPlace['kind'], keyof Palette> = { free: 'success', busy: 'info', late: 'warning', lost: 'muted', sos: 'danger', restaurant: 'primary', drop: 'text', order: 'danger', last: 'card', found: 'text' };
type SymbolLayout = NonNullable<SymbolLayerSpecification['layout']>;
const FONT = ['Noto Sans Bold'];
/** Fewer riders than this are never put together. */
const CLUSTER_FROM = 25;
const GLIDE_MS = 1000;
const FRAME_MS = 66;
/** A longer step is a new position, not a ride. */
const JUMP_KM = 1;

interface Shown extends LatLng { heading: number | null }
/** Moves the riders from the old position to the new one instead of jumping, and remembers the direction of travel. */
function useGlide(riders: MapRider[]): Record<string, Shown> {
  const still = useReducedMotion();
  const [shown, setShown] = useState<Record<string, Shown>>({});
  const now = useRef<Record<string, Shown>>({});
  const key = riders.map((r) => `${r.id},${r.lat},${r.lng}`).join(';');
  const latest = useRef(riders);
  useEffect(() => { latest.current = riders; }, [riders]);
  useEffect(() => {
    const from = now.current;
    const to: Record<string, Shown> = {};
    let moved = false;
    for (const r of latest.current) {
      const old = from[r.id];
      const far = !old || still || kmBetween(old, r) > JUMP_KM;
      if (!far && (old.lat !== r.lat || old.lng !== r.lng)) moved = true;
      to[r.id] = { lat: r.lat, lng: r.lng, heading: (old && headingOf(old, r)) ?? old?.heading ?? null };
    }
    const start = Date.now();
    let frame = 0, last = 0;
    const step = () => {
      const t = moved ? Math.min(1, (Date.now() - start) / GLIDE_MS) : 1;
      if (t === 1 || Date.now() - last >= FRAME_MS) {
        last = Date.now();
        now.current = Object.fromEntries(Object.entries(to).map(([id, p]) => {
          const old = from[id];
          return [id, old && !still && kmBetween(old, p) <= JUMP_KM ? { ...between(old, p, t), heading: p.heading } : p];
        }));
        setShown(now.current);
      }
      if (t < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [key, still]);
  return shown;
}

const point = (p: LatLng, properties: Record<string, unknown>): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } });
const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
const lineOf = (line: LatLng[], kind: string): GeoJSON.Feature => ({ type: 'Feature', properties: { kind }, geometry: { type: 'LineString', coordinates: line.map((p) => [p.lng, p.lat]) } });

export function RidersMap({ camera, start, riders, chosenId, places, zones, busy, route, trail, onRider, onPlace, onHand, onMoved }: {
  camera: RefObject<CameraRef | null>;
  /** What the map shows first. */
  start: { bounds: Bounds; padding: { top: number; right: number; bottom: number; left: number } } | null;
  riders: MapRider[]; chosenId: string | null; places: MapPlace[];
  /** Delivery zones to draw, with the words on their edge. */
  zones: Zone[];
  /** Ends of orders on the road or waiting: the more on one spot, the darker it gets. */
  busy: LatLng[];
  route: { line: LatLng[]; estimate: boolean } | null; trail: LatLng[] | null;
  onRider: (id: string) => void; onPlace: (p: MapPlace) => void;
  /** The map was moved by hand. */
  onHand: () => void;
  /** The middle of the map, after each move. */
  onMoved: (center: LatLng) => void;
}) {
  const { c, isDark } = useTheme();
  const theme = isDark ? 'dark' : 'light';
  const { style, failed } = useMapStyle(isDark);
  const at = useGlide(riders);
  const group = useRef<GeoJSONSourceRef>(null);

  if (!style) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl, backgroundColor: c.sunken }}>
        <ActivityIndicator color={c.primary} />
        <Txt color="muted" style={{ textAlign: 'center' }}>{failed ? 'The map did not load. We keep trying. The list works without it.' : 'Loading the map'}</Txt>
      </View>
    );
  }

  const feature = (r: MapRider) => {
    const kind = r.sos ? 'sos' : r.state;
    const p = at[r.id] ?? { ...r, heading: null };
    // An old position has no direction of travel.
    const heading = p.heading !== null && (r.state === 'free' || r.state === 'busy') ? p.heading : undefined;
    return point(p, { id: r.id, name: r.name, icon: `${kind}-${theme}`, color: c[COLOR[kind]], old: r.state === 'late' || r.state === 'lost', big: r.sos || r.id === chosenId, ...(heading === undefined ? {} : { heading }) });
  };
  const others = collection(riders.filter((r) => r.id !== chosenId).map(feature));
  const chosen = collection(riders.filter((r) => r.id === chosenId).map(feature));
  const spots = collection(places.map((p, i) => point(p, { i, name: p.name, icon: `${p.kind}-${theme}`, color: c[COLOR[p.kind]], edge: p.kind === 'last' ? c.muted : c.card, small: p.kind === 'restaurant' || p.kind === 'drop' || p.kind === 'last' })));
  const areas = collection(zones.flatMap((z): GeoJSON.Feature[] => { const ring = zoneRing(z); return ring ? [{ type: 'Feature', properties: { name: z.name }, geometry: { type: 'Polygon', coordinates: [ring] } }] : []; }));
  const lines = collection([...(trail && trail.length > 1 ? [lineOf(trail, 'trail')] : []), ...(route ? [lineOf(route.line, route.estimate ? 'estimate' : 'road')] : [])]);

  const label: SymbolLayout = { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 1.6], 'text-max-width': 9, 'text-optional': true };
  const labelPaint = { 'text-color': c.text, 'text-halo-color': c.card, 'text-halo-width': 1.6 };
  const ids = Object.entries(ICONS[theme]);

  const riderLayers = (id: string) => [
    <Layer key="heading" id={`${id}-heading`} type="symbol" filter={['has', 'heading']}
      layout={{ 'icon-image': `heading-${theme}`, 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map', 'icon-offset': ['case', ['get', 'big'], ['literal', [0, -30]], ['literal', [0, -23]]], 'icon-allow-overlap': true, 'icon-ignore-placement': true }} />,
    <Layer key="dot" id={`${id}-dot`} type="circle" filter={['!', ['has', 'point_count']]}
      paint={{ 'circle-radius': ['case', ['get', 'big'], 20, 15], 'circle-color': ['get', 'color'], 'circle-opacity': ['case', ['get', 'old'], 0.8, 1], 'circle-stroke-width': ['case', ['get', 'big'], 4, 2.5], 'circle-stroke-color': c.card }} />,
    <Layer key="icon" id={`${id}-icon`} type="symbol" filter={['!', ['has', 'point_count']]}
      layout={{ 'icon-image': ['get', 'icon'], 'icon-size': ['case', ['get', 'big'], 0.9, 0.7], 'icon-allow-overlap': true, 'icon-ignore-placement': true, ...label }} paint={labelPaint} />,
  ];

  return (
    <View style={{ flex: 1 }} importantForAccessibility="no-hide-descendants">
      <Map style={{ flex: 1 }} mapStyle={style} logo={false} attribution={false} touchPitch={false} compass compassPosition={{ top: space.md, right: space.md }}
        onRegionWillChange={(e) => { if (e.nativeEvent.userInteraction) onHand(); }}
        onRegionDidChange={(e) => { const [lng, lat] = e.nativeEvent.center; onMoved({ lat, lng }); }}>
        <Camera ref={camera} initialViewState={start ? { bounds: start.bounds, padding: start.padding } : { center: [79.5, 17], zoom: 5 }} />
        <Images images={Object.fromEntries(ids.map(([k, v]) => [`${k}-${theme}`, v]))} />
        {/* Always here, empty when off: the order of the sources is the order of drawing. */}
        <GeoJSONSource id="fl-zones" data={areas}>
          <Layer id="fl-zones-area" type="fill" paint={{ 'fill-color': c.success, 'fill-opacity': 0.08 }} />
          <Layer id="fl-zones-edge" type="line" layout={{ 'line-join': 'round' }} paint={{ 'line-color': c.success, 'line-width': 2, 'line-dasharray': [3, 2] }} />
          <Layer id="fl-zones-name" type="symbol" minzoom={11} layout={{ 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11 }} paint={labelPaint} />
        </GeoJSONSource>
        {/* shortcut: overlapping circles as on the website, not a density grid; use one if a town has hundreds of orders at a time. */}
        <GeoJSONSource id="fl-busy" data={collection(busy.map((p) => point(p, {})))}>
          <Layer id="fl-busy-wide" type="circle" paint={{ 'circle-radius': 40, 'circle-color': c.danger, 'circle-opacity': 0.14 }} />
          <Layer id="fl-busy-near" type="circle" paint={{ 'circle-radius': 24, 'circle-color': c.danger, 'circle-opacity': 0.14 }} />
        </GeoJSONSource>
        <GeoJSONSource id="fl-lines" data={lines}>
          <Layer id="fl-trail" type="line" filter={['==', ['get', 'kind'], 'trail']} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': c.muted, 'line-width': 4, 'line-opacity': 0.8 }} />
          <Layer id="fl-road-edge" type="line" filter={['==', ['get', 'kind'], 'road']} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': c.card, 'line-width': 10 }} />
          <Layer id="fl-road" type="line" filter={['==', ['get', 'kind'], 'road']} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': c.info, 'line-width': 6 }} />
          <Layer id="fl-estimate" type="line" filter={['==', ['get', 'kind'], 'estimate']} paint={{ 'line-color': c.info, 'line-width': 4, 'line-dasharray': [1.5, 1.5] }} />
        </GeoJSONSource>
        <GeoJSONSource id="fl-places" data={spots} onPress={(e) => { e.stopPropagation(); const p = places[Number(e.nativeEvent.features[0]?.properties?.i)]; if (p) { haptic.select(); onPlace(p); } }}>
          <Layer id="fl-places-dot" type="circle" paint={{ 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['case', ['get', 'small'], 4, 11], 13, ['case', ['get', 'small'], 11, 14]], 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': ['get', 'edge'] }} />
          <Layer id="fl-places-icon" type="symbol" filter={['!', ['get', 'small']]} layout={{ 'icon-image': ['get', 'icon'], 'icon-size': 0.62, 'icon-allow-overlap': true, 'icon-ignore-placement': true, ...label }} paint={labelPaint} />
          <Layer id="fl-places-small" type="symbol" minzoom={12.5} filter={['get', 'small']} layout={{ 'icon-image': ['get', 'icon'], 'icon-size': 0.52, 'icon-allow-overlap': true, 'icon-ignore-placement': true, ...label, 'text-size': 11, 'text-offset': [0, 1.3] }} paint={labelPaint} />
        </GeoJSONSource>
        <GeoJSONSource ref={group} key={riders.length > CLUSTER_FROM ? 'many' : 'few'} id={riders.length > CLUSTER_FROM ? 'fl-riders-many' : 'fl-riders'} data={others} cluster={riders.length > CLUSTER_FROM} clusterRadius={44} clusterMaxZoom={14}
          onPress={(e) => {
            e.stopPropagation();
            const f = e.nativeEvent.features[0];
            if (!f) return;
            haptic.select();
            if (!f.properties?.point_count) return onRider(String(f.properties?.id));
            const center = (f.geometry as GeoJSON.Point).coordinates as [number, number];
            onHand();
            group.current?.getClusterExpansionZoom(Number(f.properties.cluster_id)).then((zoom) => camera.current?.easeTo({ center, zoom: zoom + 0.3, duration: 400 })).catch(() => {});
          }}>
          <Layer id="fl-group-dot" type="circle" filter={['has', 'point_count']} paint={{ 'circle-radius': ['step', ['get', 'point_count'], 19, 10, 24, 50, 30], 'circle-color': c.text, 'circle-stroke-width': 3, 'circle-stroke-color': c.card }} />
          <Layer id="fl-group-count" type="symbol" filter={['has', 'point_count']} layout={{ 'text-field': ['to-string', ['get', 'point_count']], 'text-font': FONT, 'text-size': 14, 'text-allow-overlap': true }} paint={{ 'text-color': c.card }} />
          {riderLayers('fl-rider')}
        </GeoJSONSource>
        <GeoJSONSource id="fl-chosen" data={chosen}>{riderLayers('fl-chosen')}</GeoJSONSource>
      </Map>
      <Text onPress={() => { Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {}); }} maxFontSizeMultiplier={1}
        style={{ position: 'absolute', left: 0, top: 0, paddingHorizontal: 6, paddingVertical: 2, fontSize: 10, color: c.text, backgroundColor: c.card, opacity: 0.85 }} translate="no">
        OpenFreeMap © OpenMapTiles © OpenStreetMap contributors
      </Text>
    </View>
  );
}
