/** The map of the rider pages: zones, a travelled way, one place. The riders map draws moving riders and cannot show a way with silences in it. */
import { useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';
import { Camera, GeoJSONSource, Layer, Map, type CameraRef, type SymbolLayerSpecification } from '@maplibre/maplibre-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Txt } from '@/components/ui';
import { boundsOf, zoneRing, type LatLng } from '@/lib/map-core';
import { useMapStyle } from '@/lib/map-style';
import { space, useTheme } from '@/lib/theme';

export interface Circle extends LatLng { id: string; name: string; radiusKm: number; on: boolean }
export interface Spot extends LatLng { name: string; kind: 'start' | 'end' | 'mark' | 'here' }
type Pair = [number, number];
const all = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
const at = (p: LatLng): Pair => [p.lng, p.lat];
const ring = (z: Circle) => zoneRing({ id: z.id, name: z.name, branchId: '', type: 'CIRCLE', polygon: null, centerLat: z.lat, centerLng: z.lng, radiusKm: z.radiusKm }) ?? [];
const NONE: never[] = [];

export function FleetMap({ circles = NONE, way = NONE, spots = NONE, cursor, onPress }: {
  circles?: Circle[];
  /** In parts: between two parts nobody knows the way. */
  way?: LatLng[][];
  spots?: Spot[]; cursor?: LatLng | null; onPress?: (p: LatLng) => void;
}) {
  const { c, isDark } = useTheme();
  const { style, failed } = useMapStyle(isDark);
  const still = useReducedMotion();
  const camera = useRef<CameraRef>(null);
  const shapes = useMemo(() => all(circles.map((z) => ({ type: 'Feature', properties: { name: z.name, on: z.on }, geometry: { type: 'Polygon', coordinates: [ring(z)] } }))), [circles]);
  const lines = useMemo(() => all(way.flatMap((part, i): GeoJSON.Feature[] => {
    const before = way[i - 1];
    return [
      ...(part.length > 1 ? [{ type: 'Feature' as const, properties: { gap: false }, geometry: { type: 'LineString' as const, coordinates: part.map(at) } }] : []),
      ...(before ? [{ type: 'Feature' as const, properties: { gap: true }, geometry: { type: 'LineString' as const, coordinates: [at(before[before.length - 1]), at(part[0])] } }] : []),
    ];
  })), [way]);
  const color = { start: c.primary, end: c.text, mark: c.info, here: c.danger };
  const dots = all([...spots, ...(cursor ? [{ ...cursor, name: '', kind: 'here' as const }] : [])].map((p) => ({ type: 'Feature', properties: { name: p.name, color: color[p.kind], big: p.kind !== 'mark' }, geometry: { type: 'Point', coordinates: at(p) } })));

  // What the map is about: when that changes, all of it comes into view. The cursor moves inside it.
  const corners: LatLng[] = [...circles.flatMap((z) => ring(z).map(([lng, lat]) => ({ lat, lng }))), ...way.flat(), ...spots];
  const bounds = boundsOf(corners);
  const key = bounds?.join(',') ?? '';
  const first = useRef(key);
  useEffect(() => {
    if (!key || key === first.current) return;
    first.current = key;
    camera.current?.fitBounds(key.split(',').map(Number) as [number, number, number, number], { padding: PADDING, duration: still ? 0 : 400 });
  }, [key, still]);

  if (!style) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg, backgroundColor: c.sunken }}>
        <ActivityIndicator color={c.primary} />
        <Txt v="small" color="muted" style={{ textAlign: 'center' }}>{failed ? 'The map did not load. We keep trying.' : 'Loading the map'}</Txt>
      </View>
    );
  }
  const label: NonNullable<SymbolLayerSpecification['layout']> = { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12 };
  const labelPaint = { 'text-color': c.text, 'text-halo-color': c.card, 'text-halo-width': 1.6 };
  return (
    <View style={{ flex: 1 }} importantForAccessibility="no-hide-descendants">
      <Map style={{ flex: 1 }} mapStyle={style} logo={false} attribution={false} touchPitch={false} onPress={onPress && ((e) => { const [lng, lat] = e.nativeEvent.lngLat; onPress({ lat, lng }); })}>
        <Camera ref={camera} initialViewState={bounds ? { bounds, padding: PADDING } : { center: [79.5, 17], zoom: 5 }} />
        <GeoJSONSource id="ft-areas" data={shapes}>
          <Layer id="ft-areas-fill" type="fill" paint={{ 'fill-color': ['case', ['get', 'on'], c.warning, c.muted], 'fill-opacity': 0.18 }} />
          <Layer id="ft-areas-edge" type="line" paint={{ 'line-color': ['case', ['get', 'on'], c.warning, c.muted], 'line-width': 2 }} />
          <Layer id="ft-areas-name" type="symbol" layout={label} paint={labelPaint} />
        </GeoJSONSource>
        <GeoJSONSource id="ft-way" data={lines}>
          <Layer id="ft-way-known" type="line" filter={['!', ['get', 'gap']]} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': c.info, 'line-width': 5 }} />
          <Layer id="ft-way-gap" type="line" filter={['get', 'gap']} paint={{ 'line-color': c.muted, 'line-width': 3, 'line-dasharray': [1.5, 1.5] }} />
        </GeoJSONSource>
        <GeoJSONSource id="ft-spots" data={dots}>
          <Layer id="ft-spots-dot" type="circle" paint={{ 'circle-radius': ['case', ['get', 'big'], 9, 6], 'circle-color': ['get', 'color'], 'circle-stroke-width': 3, 'circle-stroke-color': c.card }} />
          <Layer id="ft-spots-name" type="symbol" layout={{ ...label, 'text-anchor': 'top', 'text-offset': [0, 1], 'text-optional': true }} paint={labelPaint} />
        </GeoJSONSource>
      </Map>
      <Text onPress={() => { Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {}); }} maxFontSizeMultiplier={1} translate="no"
        style={{ position: 'absolute', left: 0, top: 0, paddingHorizontal: 6, paddingVertical: 2, fontSize: 10, color: c.text, backgroundColor: c.card, opacity: 0.85 }}>
        OpenFreeMap © OpenMapTiles © OpenStreetMap contributors
      </Text>
    </View>
  );
}
const PADDING = { top: 28, right: 28, bottom: 28, left: 28 };
