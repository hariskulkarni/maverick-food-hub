/**
 * Delivery zones to and from map files: GeoJSON both ways, KML (Google My Maps) in.
 * Only names and areas travel in a file, never fees.
 */
import { SaxesParser } from 'saxes';
import type { ZoneArea } from '@/server/delivery/geo-util';
import { ringAreaKm2 } from './map-math';
import { inIndia } from './place';

export const MAX_ZONE_POINTS = 2000;
export const MAX_ZONE_FILE_BYTES = 1_000_000;
const MAX_ZONES = 50;
const MAX_RADIUS_KM = 100;
const MIN_AREA_KM2 = 0.001;

type Ring = [number, number][];
interface ZoneFeature { type: 'Feature'; properties: { name: string; radiusKm?: number | null }; geometry: { type: 'Polygon' | 'Point'; coordinates: unknown } }
export type ZoneOutline = Omit<ZoneArea, 'pincodes'>;
export type FileZone = ZoneOutline & { name: string } & (
  | { type: 'POLYGON'; polygon: Ring }
  | { type: 'CIRCLE'; centerLat: number; centerLng: number; radiusKm: number }
);
/** `problems`: one sentence for each thing that was left out. */
export interface ZoneFile { zones: FileZone[]; problems: string[] }

/** The zones as GeoJSON. A circle is a point with `radiusKm`; pincode zones have no area and stay out. */
export function zonesToGeoJson(zones: (ZoneOutline & { name: string })[]) {
  return {
    type: 'FeatureCollection',
    features: zones.flatMap((z): ZoneFeature[] => {
      const ring = z.polygon as Ring | null;
      if (z.type === 'POLYGON' && ring?.length) {
        return [{ type: 'Feature', properties: { name: z.name }, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]!]] } }];
      }
      if (z.type === 'CIRCLE' && z.centerLat != null && z.centerLng != null) {
        return [{ type: 'Feature', properties: { name: z.name, radiusKm: z.radiusKm }, geometry: { type: 'Point', coordinates: [z.centerLng, z.centerLat] } }];
      }
      return [];
    }),
  };
}

/** Which side of the line a-b the point c is on. */
const side = (a: number[], b: number[], c: number[]) => Math.sign((b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!));

function crossesItself(ring: Ring): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      const c = ring[j]!;
      const d = ring[(j + 1) % n]!;
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}

/** The outline without repeated points, or what is wrong with it. */
function checkRing(raw: unknown): Ring | string {
  if (!Array.isArray(raw)) return 'has no readable corners';
  if (raw.length > MAX_ZONE_POINTS + 1) return `has more than ${MAX_ZONE_POINTS} corners`;
  const ring: Ring = [];
  for (const p of raw) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return 'has no readable corners';
    const last = ring[ring.length - 1];
    if (last?.[0] !== p[0] || last?.[1] !== p[1]) ring.push([p[0], p[1]]);
  }
  const [first, last] = [ring[0], ring[ring.length - 1]];
  if (ring.length > 1 && first![0] === last![0] && first![1] === last![1]) ring.pop();
  if (ring.length < 3) return 'has fewer than 3 corners';
  if (ring.length > MAX_ZONE_POINTS) return `has more than ${MAX_ZONE_POINTS} corners`;
  if (!ring.every(([lng, lat]) => inIndia({ lat, lng }))) {
    return ring.every(([lat, lng]) => inIndia({ lat, lng })) ? 'has latitude and longitude the wrong way round' : 'is not completely inside India';
  }
  if (crossesItself(ring)) return 'has edges that cross each other';
  if (ringAreaKm2(ring) < MIN_AREA_KM2) return 'is too small to be a delivery zone';
  return ring;
}

/** One area as a file has it: the outline first, then any holes. */
interface RawArea { name: unknown; rings?: unknown; center?: unknown; radiusKm?: unknown }

function areasInGeoJson(text: string): { areas: RawArea[]; others: number } {
  const areas: RawArea[] = [];
  let others = 0;
  const visit = (g: any, props: any) => {
    if (g?.type === 'FeatureCollection' && Array.isArray(g.features)) g.features.forEach((f: unknown) => visit(f, null));
    else if (g?.type === 'Feature') visit(g.geometry, g.properties);
    else if (g?.type === 'GeometryCollection' && Array.isArray(g.geometries)) g.geometries.forEach((x: unknown) => visit(x, props));
    else if (g?.type === 'Polygon') areas.push({ name: props?.name, rings: g.coordinates });
    else if (g?.type === 'MultiPolygon' && Array.isArray(g.coordinates)) g.coordinates.forEach((rings: unknown) => areas.push({ name: props?.name, rings }));
    else if (g?.type === 'Point' && props?.radiusKm != null) areas.push({ name: props.name, center: g.coordinates, radiusKm: props.radiusKm });
    else others++;
  };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('This file is damaged or is not a GeoJSON file.');
  }
  visit(json, null);
  return { areas, others };
}

interface Mark { name?: string; polygons: { outer: number[][][]; holes: number[][][] }[] }

function areasInKml(text: string): { areas: RawArea[]; others: number } {
  const damaged = () => { throw new Error('This file is damaged or is not a KML file.'); };
  const marks: Mark[] = [];
  const open: string[] = [];
  let words = '';
  const parser = new SaxesParser({ xmlns: true });
  parser.on('error', damaged);
  // Map programs never write one, and it can make a small file grow without limit.
  parser.on('doctype', damaged);
  parser.on('opentag', ({ local }) => {
    open.push(local);
    words = '';
    if (local === 'Placemark') marks.push({ polygons: [] });
    else if (local === 'Polygon') marks.at(-1)?.polygons.push({ outer: [], holes: [] });
  });
  parser.on('text', (t) => { words += t; });
  parser.on('cdata', (t) => { words += t; });
  parser.on('closetag', () => {
    const tag = open.pop();
    const mark = open.includes('Placemark') ? marks.at(-1) : undefined;
    if (tag === 'name' && mark) mark.name ??= words;
    const polygon = tag === 'coordinates' && open.includes('Polygon') ? mark?.polygons.at(-1) : undefined;
    polygon?.[open.includes('innerBoundaryIs') ? 'holes' : 'outer'].push(words.trim().split(/\s+/).map((c) => c.split(',').map(Number)));
    words = '';
  });
  parser.write(text).close();
  return {
    areas: marks.flatMap((m) => m.polygons.map(({ outer, holes }) => ({ name: m.name, rings: [...outer, ...holes] }))),
    others: marks.filter((m) => !m.polygons.length).length,
  };
}

/** Reads a GeoJSON or KML file. Throws an Error to show as it is when nothing in it can be read. */
export function readZoneFile(text: string): ZoneFile {
  const body = text.replace(/^\uFEFF/, '').trim();
  if (body.startsWith('PK')) throw new Error('This is a KMZ file. In Google My Maps, choose to export as KML instead, then try again.');
  if (!/^[{<]/.test(body)) throw new Error('Choose a GeoJSON or KML file.');
  const { areas, others } = body.startsWith('<') ? areasInKml(body) : areasInGeoJson(body);
  if (areas.length > MAX_ZONES) throw new Error(`This file has ${areas.length} areas. ${MAX_ZONES} at a time is the limit.`);

  const zones: FileZone[] = [];
  const problems: string[] = [];
  const used = new Set<string>();
  areas.forEach((a, i) => {
    const base = (typeof a.name === 'string' && a.name.trim().replace(/\s+/g, ' ').slice(0, 70)) || `Zone ${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base} (${n})`;
    used.add(name);
    const left = (why: string) => problems.push(`“${name}” ${why}.`);
    if (a.center !== undefined) {
      const [lng, lat] = Array.isArray(a.center) ? a.center : [];
      const r = a.radiusKm;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inIndia({ lat, lng })) return left('is not inside India');
      if (typeof r !== 'number' || !(r > 0 && r <= MAX_RADIUS_KM)) return left(`needs a radius of up to ${MAX_RADIUS_KM} km`);
      return zones.push({ name, type: 'CIRCLE', polygon: null, centerLat: lat, centerLng: lng, radiusKm: r });
    }
    const rings = Array.isArray(a.rings) ? a.rings : [];
    if (rings.length > 1) return left('has a hole in it, which a delivery zone cannot have');
    const ring = checkRing(rings[0]);
    if (typeof ring === 'string') return left(ring);
    zones.push({ name, type: 'POLYGON', polygon: ring, centerLat: null, centerLng: null, radiusKm: null });
  });
  if (others) problems.push(others === 1 ? '1 pin or line was left out.' : `${others} pins or lines were left out.`);
  if (!areas.length) throw new Error('There is no area in this file. Draw the zones as closed shapes, not as pins or lines.');
  return { zones, problems };
}
