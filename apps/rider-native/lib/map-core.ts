/**
 * Map sums with no phone parts, tested in apps/web/__tests__/lib/rider-guidance.test.ts:
 * import nothing native here.
 */
import type { LatLng } from './geo';

/** [west, south, east, north] */
export type Bounds = [number, number, number, number];

/** The box round these points, never smaller than about 1.5 km across. Null without points. */
export function boundsOf(points: LatLng[], minDeg = 0.015): Bounds | null {
  if (points.length === 0) return null;
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const padLat = Math.max(0, minDeg - (Math.max(...lats) - Math.min(...lats))) / 2;
  const padLng = Math.max(0, minDeg - (Math.max(...lngs) - Math.min(...lngs))) / 2;
  return [Math.min(...lngs) - padLng, Math.min(...lats) - padLat, Math.max(...lngs) + padLng, Math.max(...lats) + padLat];
}

const IST_OFFSET_H = 5.5;

/** The dark map is used from 6:30 in the evening to 6 in the morning, India time. */
export function isNight(now: number): boolean {
  const hour = (now / 3_600_000 + IST_OFFSET_H) % 24;
  return hour >= 18.5 || hour < 6;
}

/** What the rider chose with the day and night button, and what the clock said at that moment. */
export interface NightChoice {
  night: boolean;
  clock: boolean;
}

/** A choice made by day holds by day, one made in the evening holds in the evening; otherwise the clock decides. */
export const nightMap = (choice: NightChoice | null, now: number): boolean =>
  choice && choice.clock === isNight(now) ? choice.night : isNight(now);

/**
 * The free night style draws its roads almost black on black. These colours make the streets and their names readable. The day style has other layer names.
 * The website has the same table in components/map/basemap.ts (tested).
 */
export const NIGHT_ROADS: Record<string, Record<string, unknown>> = {
  highway_path: { 'line-color': '#434b5c' },
  highway_minor: { 'line-color': '#4d566a', 'line-opacity': 1 },
  highway_major_casing: { 'line-color': '#262c38' },
  highway_major_inner: { 'line-color': '#76829b' },
  highway_major_subtle: { 'line-color': '#5b6579' },
  highway_motorway_casing: { 'line-color': '#262c38' },
  highway_motorway_inner: { 'line-color': '#98a4bd' },
  highway_motorway_subtle: { 'line-color': '#5b6579' },
  highway_name_other: { 'text-color': '#d3d9e4' },
  highway_name_motorway: { 'text-color': '#d3d9e4' },
};

interface StyleLike {
  layers: { id?: string; type: string; 'source-layer'?: string; paint?: object }[];
  sources: Record<string, unknown>;
}

/**
 * The map style with readable night roads, without country and state borders and without 3D buildings (slow on
 * cheap phones). `tiles` replaces the tile address with the one a saved area was downloaded from.
 */
export function slimStyle<T extends StyleLike>(style: T, tiles?: string[]): T {
  return {
    ...style,
    layers: style.layers
      .filter((l) => l['source-layer'] !== 'boundary' && l.type !== 'fill-extrusion')
      .map((l) => (NIGHT_ROADS[l.id ?? ''] ? { ...l, paint: { ...l.paint, ...NIGHT_ROADS[l.id ?? ''] } } : l)),
    sources: tiles
      ? { ...style.sources, openmaptiles: { type: 'vector', tiles, minzoom: 0, maxzoom: 14 } }
      : style.sources,
  };
}

/** Half the width of the area a rider can save, in km. */
export const SAVE_RADIUS_KM = 10;
export const SAVE_ZOOMS = { min: 8, max: 14 };

export function saveBounds(c: LatLng): Bounds {
  const dLat = SAVE_RADIUS_KM / 111.2;
  const dLng = dLat / Math.cos((c.lat * Math.PI) / 180);
  return [c.lng - dLng, c.lat - dLat, c.lng + dLng, c.lat + dLat];
}

/** How many map tiles a saved area needs. */
export function tileCount([w, s, e, n]: Bounds, min: number, max: number): number {
  const x = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z);
  const y = (lat: number, z: number) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** z);
  };
  let total = 0;
  for (let z = min; z <= max; z++) total += (x(e, z) - x(w, z) + 1) * (y(s, z) - y(n, z) + 1);
  return total;
}

const PLUS = '23456789CFGHJMPQRVWX';

/** The full plus code of a place, about 14 m across. Spec: https://github.com/google/open-location-code */
export function plusCode({ lat, lng }: LatLng): string {
  // In steps of 1/8000 degree, first rounded so that a value on an edge does not fall into the cell before it.
  let y = Math.floor(Math.round((lat + 90) * 8e6) / 1000);
  let x = Math.floor(Math.round((lng + 180) * 8e6) / 1000);
  let code = '';
  for (let i = 0; i < 5; i++) {
    code = PLUS[y % 20] + PLUS[x % 20] + code;
    y = Math.floor(y / 20);
    x = Math.floor(x / 20);
  }
  return `${code.slice(0, 8)}+${code.slice(8)}`;
}
