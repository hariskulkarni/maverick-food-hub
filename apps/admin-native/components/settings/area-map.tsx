/** The map of a pin, a delivery area or several. TalkBack skips it: every screen that uses it has the same facts and another way to enter them beside it. */
import { useEffect, useRef, type RefObject } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';
import { Camera, GeoJSONSource, Layer, Map, type CameraRef } from '@maplibre/maplibre-react-native';
import { Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { boundsOf, type LatLng } from '@/lib/map-core';
import { useMapStyle } from '@/lib/map-style';
import { toLatLng, type LngLat } from '@/lib/settings-rules';
import { radius, space, useTheme } from '@/lib/theme';

export interface Shape { ring: LngLat[]; name?: string; /** mine: being changed. idea: suggested, not taken over yet. off: a zone that is switched off. */ kind: 'mine' | 'other' | 'idea' | 'off' }
/** The middle of Guntur, where the website's maps start too. */
export const START: LatLng = { lat: 16.3067, lng: 80.4365 };
const FONT = ['Noto Sans Bold'];
const many = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
const dot = (p: LatLng, properties: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } });

export function AreaMap({ height = 360, camera, shapes = [], corners = [], chosen = null, pin, found, line = [], onPress, onCorner, onMoved, fit }: {
  height?: number; camera?: RefObject<CameraRef | null>; shapes?: Shape[]; /** Corners that can be pressed. */ corners?: LngLat[]; chosen?: number | null;
  /** The branch. */ pin?: LatLng | null; /** A searched place. */ found?: LatLng | null; /** Points of a measured way. */ line?: LatLng[];
  onPress?: (at: LatLng) => void; onCorner?: (i: number) => void; onMoved?: (center: LatLng) => void; /** The map shows all of it again when this changes. */ fit?: string;
}) {
  const { c, isDark } = useTheme();
  const { style, failed } = useMapStyle(isDark);
  const own = useRef<CameraRef>(null);
  const cam = camera ?? own;
  const all = [...shapes.flatMap((s) => s.ring.map(toLatLng)), ...(pin ? [pin] : [])];
  const bounds = boundsOf(all);
  const first = useRef(fit);
  const latest = useRef(bounds);
  useEffect(() => { latest.current = bounds; });
  useEffect(() => {
    if (fit === first.current) return;
    first.current = fit;
    if (latest.current) cam.current?.fitBounds(latest.current, { padding: { top: 48, right: 32, bottom: 32, left: 32 }, duration: 500 });
  }, [fit, cam]);

  const frame = { height, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.sunken } as const;
  if (!style) {
    return <View style={[frame, { alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg }]}><ActivityIndicator color={c.primary} /><Txt color="muted" style={{ textAlign: 'center' }}>{failed ? 'The map did not load. We keep trying.' : 'Loading the map'}</Txt></View>;
  }
  const areas = many(shapes.filter((s) => s.ring.length > 2).map((s) => ({ type: 'Feature', properties: { kind: s.kind, name: s.name ?? '' }, geometry: { type: 'Polygon', coordinates: [[...s.ring, s.ring[0]]] } })));
  const colour = ['match', ['get', 'kind'], 'mine', c.primary, 'idea', c.info, 'off', c.muted, c.success] as unknown as string;
  const open = shapes.find((s) => s.kind === 'mine' && s.ring.length === 2)?.ring;
  const lines = many([...(open ? [{ line: open, kind: 'edge' }] : []), ...(line.length > 1 ? [{ line: line.map((p): LngLat => [p.lng, p.lat]), kind: 'measure' }] : [])]
    .map((l) => ({ type: 'Feature', properties: { kind: l.kind }, geometry: { type: 'LineString', coordinates: l.line } })));
  const spots = many([...(pin ? [dot(pin, { color: c.text, size: 9 })] : []), ...(found ? [dot(found, { color: c.info, size: 9 })] : []), ...line.map((p) => dot(p, { color: c.info, size: 5 }))]);

  return (
    <View style={frame} importantForAccessibility="no-hide-descendants">
      <Map style={{ flex: 1 }} mapStyle={style} logo={false} attribution={false} touchPitch={false} touchRotate={false} compass={false}
        onPress={onPress && ((e) => { const [lng, lat] = e.nativeEvent.lngLat; haptic.select(); onPress({ lat, lng }); })}
        onRegionDidChange={onMoved && ((e) => { const [lng, lat] = e.nativeEvent.center; onMoved({ lat, lng }); })}>
        <Camera ref={cam} initialViewState={bounds ? { bounds, padding: { top: 48, right: 32, bottom: 32, left: 32 } } : { center: [START.lng, START.lat], zoom: 12 }} />
        <GeoJSONSource id="fl-areas" data={areas}>
          <Layer id="fl-areas-fill" type="fill" paint={{ 'fill-color': colour, 'fill-opacity': ['match', ['get', 'kind'], 'mine', 0.18, 0.08] }} />
          <Layer id="fl-areas-edge" type="line" filter={['!=', ['get', 'kind'], 'idea']} layout={{ 'line-join': 'round' }} paint={{ 'line-color': colour, 'line-width': ['match', ['get', 'kind'], 'mine', 3, 2] }} />
          <Layer id="fl-areas-idea" type="line" filter={['==', ['get', 'kind'], 'idea']} layout={{ 'line-join': 'round' }} paint={{ 'line-color': c.info, 'line-width': 3, 'line-dasharray': [2, 2] }} />
          <Layer id="fl-areas-name" type="symbol" layout={{ 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12 }} paint={{ 'text-color': c.text, 'text-halo-color': c.card, 'text-halo-width': 1.6 }} />
        </GeoJSONSource>
        <GeoJSONSource id="fl-lines" data={lines}>
          <Layer id="fl-lines-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': ['match', ['get', 'kind'], 'edge', c.primary, c.info], 'line-width': 4 }} />
        </GeoJSONSource>
        <GeoJSONSource id="fl-spots" data={spots}>
          <Layer id="fl-spots-dot" type="circle" paint={{ 'circle-radius': ['get', 'size'], 'circle-color': ['get', 'color'], 'circle-stroke-width': 3, 'circle-stroke-color': c.card }} />
        </GeoJSONSource>
        <GeoJSONSource id="fl-corners" data={many(corners.map((p, i) => dot(toLatLng(p), { i, on: i === chosen })))} hitbox={{ top: 22, right: 22, bottom: 22, left: 22 }}
          onPress={onCorner && ((e) => { e.stopPropagation(); const i = Number(e.nativeEvent.features[0]?.properties?.i); if (Number.isInteger(i)) { haptic.select(); onCorner(i); } })}>
          <Layer id="fl-corners-dot" type="circle" paint={{ 'circle-radius': ['case', ['get', 'on'], 12, 8], 'circle-color': ['case', ['get', 'on'], c.primary, c.card], 'circle-stroke-width': 3, 'circle-stroke-color': ['case', ['get', 'on'], c.text, c.primary] }} />
        </GeoJSONSource>
      </Map>
      <Text onPress={() => { Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {}); }} maxFontSizeMultiplier={1} translate="no"
        style={{ position: 'absolute', left: 0, top: 0, paddingHorizontal: 6, paddingVertical: 2, fontSize: 10, color: c.text, backgroundColor: c.card, opacity: 0.85 }}>
        OpenFreeMap © OpenMapTiles © OpenStreetMap contributors
      </Text>
    </View>
  );
}
