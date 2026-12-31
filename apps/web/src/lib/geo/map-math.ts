/** Pure sums behind the map screens. Safe in the browser. */
import { haversineKm } from '@/lib/utils';
import type { LatLng } from './place';

/** Arrival time as an honest range: "9–13 min". An estimate gets a wider one. */
export function etaRangeText(minutes: number, estimate = false): string {
  const low = Math.max(1, Math.floor(minutes * (estimate ? 0.8 : 0.9)));
  const high = Math.max(low + 2, Math.ceil(minutes * (estimate ? 1.5 : 1.25)));
  return `${low}–${high} min`;
}

export const kmText = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);

/** The part of a route still ahead of `at`, starting at the nearest point on the line, and how far off the line `at` is. */
export function remainingLine(line: LatLng[], at: LatLng): { line: LatLng[]; offM: number } {
  let best = { d2: Infinity, i: 0, point: line[0] ?? at };
  const kx = Math.cos((at.lat * Math.PI) / 180);
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const dx = (b.lng - a.lng) * kx;
    const dy = b.lat - a.lat;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(1, Math.max(0, (((at.lng - a.lng) * kx) * dx + (at.lat - a.lat) * dy) / len2)) : 0;
    const point = { lat: a.lat + dy * t, lng: a.lng + (b.lng - a.lng) * t };
    const d2 = ((point.lng - at.lng) * kx) ** 2 + (point.lat - at.lat) ** 2;
    if (d2 < best.d2) best = { d2, i, point };
  }
  return { line: [best.point, ...line.slice(best.i + 1)], offM: haversineKm(best.point, at) * 1000 };
}

/** Compass direction of travel in degrees, or null when the move is too small to tell from GPS noise. */
export function headingOf(from: LatLng, to: LatLng, minM = 8): number | null {
  if (haversineKm(from, to) * 1000 < minM) return null;
  const dx = (to.lng - from.lng) * Math.cos((from.lat * Math.PI) / 180);
  return Math.round((Math.atan2(dx, to.lat - from.lat) * 180) / Math.PI + 360) % 360;
}

/** Puts points that share a square of the screen together. */
export function groupByCell<T extends { x: number; y: number }>(points: T[], size: number): T[][] {
  const cells = new Map<string, T[]>();
  for (const p of points) {
    const key = `${Math.floor(p.x / size)}:${Math.floor(p.y / size)}`;
    const cell = cells.get(key);
    if (cell) cell.push(p);
    else cells.set(key, [p]);
  }
  return [...cells.values()];
}

/** Soonest first. Those without a travel time yet come last, by distance. */
export function byTravelTime<T extends { km: number; min?: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.min ?? Infinity) - (b.min ?? Infinity) || a.km - b.km);
}

/** The view of a map as a link ending, the way OpenStreetMap writes it. After the #, so it never reaches a server log. */
export const viewHash = (zoom: number, at: LatLng) => `#map=${Math.round(zoom)}/${at.lat.toFixed(5)}/${at.lng.toFixed(5)}`;

export function readViewHash(hash: string): (LatLng & { zoom: number }) | null {
  const m = /^#map=(\d{1,2})\/(-?\d{1,2}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)$/.exec(hash);
  if (!m) return null;
  const [zoom, lat, lng] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return zoom >= 3 && zoom <= 19 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { zoom, lat, lng } : null;
}

type Ring = [number, number][];

/** Area inside a ring of [lng, lat] points, on the globe. */
export function ringAreaKm2(ring: Ring): number {
  const rad = Math.PI / 180;
  let sum = 0;
  ring.forEach(([lng, lat], i) => {
    const [lng2, lat2] = ring[(i + 1) % ring.length]!;
    sum += (lng2 - lng) * rad * (2 + Math.sin(lat * rad) + Math.sin(lat2 * rad));
  });
  return Math.abs((sum * 6371 * 6371) / 2);
}

/** The largest outer ring in a GeoJSON answer, open (last point not repeated); null when there is none. */
export function largestRing(geo: unknown): Ring | null {
  const rings: Ring[] = [];
  const visit = (g: any) => {
    if (g?.type === 'FeatureCollection') g.features?.forEach(visit);
    else if (g?.type === 'Feature') visit(g.geometry);
    else if (g?.type === 'Polygon') rings.push(g.coordinates?.[0] ?? []);
    else if (g?.type === 'MultiPolygon') g.coordinates?.forEach((p: Ring[]) => rings.push(p?.[0] ?? []));
  };
  visit(geo);
  const best = rings.filter((r) => r.length >= 4).sort((a, b) => ringAreaKm2(b) - ringAreaKm2(a))[0];
  if (!best) return null;
  const [first, last] = [best[0]!, best[best.length - 1]!];
  return first[0] === last[0] && first[1] === last[1] ? best.slice(0, -1) : best;
}
