/**
 * Sums and rules of the riders map with no phone parts, tested in apps/web/__tests__/lib/admin-map-core.test.ts:
 * import nothing native here.
 */
import { deviceReason, type DeviceHealth, type DeviceReason } from './map-device';

export interface LatLng { lat: number; lng: number }
/** [west, south, east, north] */
export type Bounds = [number, number, number, number];

/** A rider as the server's live snapshot sends them (apps/web/src/lib/live-fleet.ts). */
export interface FleetRider extends LatLng {
  riderId: string; name?: string;
  /** When the plotted position was measured. */
  at: string;
  /** When the rider's app was last heard from. */
  seenAt?: string;
  status?: 'IDLE' | 'PENDING' | 'ACCEPTED' | 'PICKED_UP';
  orderId?: string; activeOrders?: number;
  /** End of the current leg: the restaurant before pickup, the customer after. */
  dest?: LatLng | null;
  isTest?: boolean; suspended?: boolean;
  /** Platform staff only. */
  accuracyM?: number; device?: DeviceHealth | null;
}
/** Where an off-duty rider was last. Platform staff only. */
export interface LastPlace extends LatLng { riderId: string; name: string; at: string }

// ── How old is a position ───────────────────────────────────────────────────
/** Same windows as the website: silent for 2 minutes is late, for 5 is lost. */
export const LATE_MS = 2 * 60_000;
export const LOST_MS = 5 * 60_000;
export type Signal = 'live' | 'late' | 'lost';

const since = (iso: string | undefined, now: number) => (iso ? Math.max(0, now - new Date(iso).getTime()) : Infinity);

/** `live` only when both the app was heard and the position was measured just now: an app can talk while its GPS stands still. */
export function signalOf(r: { at?: string; seenAt?: string }, now: number): Signal {
  const seen = since(r.seenAt ?? r.at, now);
  return seen > LOST_MS ? 'lost' : seen > LATE_MS || since(r.at, now) > LATE_MS ? 'late' : 'live';
}

export type PinState = 'free' | 'busy' | 'late' | 'lost';
export const isBusy = (r: Pick<FleetRider, 'status'>) => !!r.status && r.status !== 'IDLE';
export function pinState(r: FleetRider, now: number): PinState {
  const s = signalOf(r, now);
  return s !== 'live' ? s : isBusy(r) ? 'busy' : 'free';
}

/** "12 sec", "6 min", "2 h": the age of something, in whole steps and never rounded to look newer. */
export function ageParts(iso: string, now: number): { n: number; unit: 'sec' | 'min' | 'h' | 'd' } {
  const s = Math.floor(since(iso, now) / 1000);
  return s < 60 ? { n: s, unit: 'sec' } : s < 3600 ? { n: Math.floor(s / 60), unit: 'min' } : s < 86_400 ? { n: Math.floor(s / 3600), unit: 'h' } : { n: Math.floor(s / 86_400), unit: 'd' };
}
export const ageText = (iso: string, now: number) => {
  const { n, unit } = ageParts(iso, now);
  return unit === 'sec' ? `${n} sec ago` : unit === 'min' ? `${n} min ago` : unit === 'h' ? `${n} h ago` : `${n} d ago`;
};

// ── The list ────────────────────────────────────────────────────────────────
export interface ListRider {
  id: string; name: string; phone: string | null; vehicle: string | null;
  /** `duty`: on duty, and the server tells no more, because the rider has no order of this restaurant. */
  state: PinState | 'nogps' | 'duty' | 'off';
  /** Only for a rider who is on duty and has sent a position. */
  live: FleetRider | null;
  seenAt?: string;
  isTest?: boolean; suspended?: boolean;
  /** Platform only: what the phone reported, and the one thing to do about it. */
  device?: DeviceHealth | null; reason?: DeviceReason | null;
  /** Off duty, and staff turned this layer on. An old place, never the place now. */
  last?: LastPlace;
}
export interface KnownRider { id: string; name: string | null; phone: string | null; isOnline: boolean; vehicle: string | null; isTest?: boolean }
export interface Snapshot {
  riders: FleetRider[];
  /** Drops of the orders which the riders carry; the id is the order's. */
  customers: (LatLng & { id: string; name?: string })[];
  /** On duty, but the phone has sent no position. */
  waiting: { riderId: string; name?: string; seenAt?: string; gpsEnabled?: boolean | null; isTest?: boolean; device?: DeviceHealth | null }[];
}

const ORDER: Record<ListRider['state'], number> = { lost: 0, late: 1, nogps: 2, busy: 3, free: 4, duty: 5, off: 6 };

/**
 * Everyone in one list: riders on the map, riders on duty without a position, and the others of the directory.
 * `last`: the last places of off-duty riders, when that layer is on; nobody on duty gets one.
 * A rider of the directory never gets a position from it. `everyone`: the snapshot holds all riders on duty (platform),
 * so who is not in it is off duty; a restaurant's snapshot holds only riders with an order of theirs.
 */
export function riderList(snap: Snapshot, known: KnownRider[], now: number, everyone: boolean, last: LastPlace[] = []): ListRider[] {
  const book = new Map(known.map((k) => [k.id, k]));
  const out = new Map<string, ListRider>();
  const add = (id: string, name: string | undefined, rest: Omit<ListRider, 'id' | 'name' | 'phone' | 'vehicle'>) => {
    const k = book.get(id);
    out.set(id, { id, name: name ?? k?.name ?? '', phone: k?.phone ?? null, vehicle: k?.vehicle ?? null, ...rest });
  };
  const phone = (device: DeviceHealth | null | undefined, heard: boolean) => (everyone ? { device: device ?? null, reason: deviceReason(device, heard) } : {});
  for (const r of snap.riders) add(r.riderId, r.name, { state: pinState(r, now), live: r, seenAt: r.seenAt ?? r.at, isTest: r.isTest, suspended: r.suspended, ...phone(r.device, signalOf({ seenAt: r.seenAt ?? r.at, at: r.seenAt ?? r.at }, now) === 'live') });
  for (const w of snap.waiting) if (!out.has(w.riderId)) add(w.riderId, w.name, { state: 'nogps', live: null, seenAt: w.seenAt, isTest: w.isTest, ...phone(w.device, true) });
  for (const k of known) if (!out.has(k.id)) add(k.id, k.name ?? undefined, { state: k.isOnline && !everyone ? 'duty' : 'off', live: null, isTest: k.isTest });
  if (everyone) for (const p of last) {
    const r = out.get(p.riderId);
    if (!r) add(p.riderId, p.name, { state: 'off', live: null, last: p });
    else if (r.state === 'off') r.last = p;
  }
  return [...out.values()].sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.name.localeCompare(b.name));
}

export type RiderFilter = 'all' | 'free' | 'busy' | 'signal' | 'off';
const inFilter = (r: ListRider, f: RiderFilter) =>
  f === 'all' ? true
  : f === 'free' ? r.state === 'free' || r.state === 'duty'
  // Late or lost, a rider with an order still has the order.
  : f === 'busy' ? r.state === 'busy' || (!!r.live && isBusy(r.live))
  : f === 'signal' ? r.state === 'late' || r.state === 'lost' || r.state === 'nogps'
  : r.state === 'off';

export const digits = (s: string) => s.replace(/\D/g, '');
/** By name, or by three or more digits of the phone number. */
export function matches(r: { name: string | null; phone: string | null; vehicle?: string | null }, q: string) {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  const plate = (s: string) => s.toLowerCase().replace(/[\s-]/g, '');
  const d = digits(t);
  return !!r.name?.toLowerCase().includes(t) || (d.length >= 3 && digits(t).length === t.replace(/[\s+-]/g, '').length && !!r.phone && digits(r.phone).includes(d))
    || (!!r.vehicle && plate(r.vehicle).includes(plate(t)));
}
export const filterRiders = (list: ListRider[], f: RiderFilter, q: string) => list.filter((r) => inFilter(r, f) && matches(r, q));
/** Test and suspended riders are in the list but are never counted, as on the website. */
export const countRiders = (list: ListRider[], f: RiderFilter) => list.filter((r) => !r.isTest && !r.suspended && inFilter(r, f)).length;

// ── Geometry ────────────────────────────────────────────────────────────────
const rad = (d: number) => (d * Math.PI) / 180;
export function kmBetween(a: LatLng, b: LatLng) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const kmText = (km: number) => (km < 0.995 ? `${Math.round(km * 100) * 10} m` : `${km.toFixed(1)} km`);

/** Direction of travel in degrees from north. Null for a step so short that it says nothing. */
export function headingOf(a: LatLng, b: LatLng): number | null {
  if (kmBetween(a, b) < 0.008) return null;
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** The box round these points, never smaller than about 1.5 km across. Null without points. */
export function boundsOf(points: LatLng[], minDeg = 0.015): Bounds | null {
  if (!points.length) return null;
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const padLat = Math.max(0, minDeg - (Math.max(...lats) - Math.min(...lats))) / 2;
  const padLng = Math.max(0, minDeg - (Math.max(...lngs) - Math.min(...lngs))) / 2;
  return [Math.min(...lngs) - padLng, Math.min(...lats) - padLat, Math.max(...lngs) + padLng, Math.max(...lats) + padLat];
}

/** Google's encoded line, 5 decimals. */
export function decodeLine(s: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => {
    let shift = 0, v = 0, b: number;
    do { b = s.charCodeAt(i++) - 63; v |= (b & 31) << shift; shift += 5; } while (b >= 32 && i < s.length);
    return v & 1 ? ~(v >> 1) : v >> 1;
  };
  while (i < s.length) { lat += next(); lng += next(); out.push({ lat: lat / 1e5, lng: lng / 1e5 }); }
  return out;
}

/** What is left of a route from where the rider is now, and how far the rider is from the line. */
export function remaining(line: LatLng[], at: LatLng): { line: LatLng[]; km: number; offKm: number } {
  let best = { i: 0, p: line[0] ?? at, d: Infinity };
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const k = Math.cos(rad(at.lat));
    const dx = (b.lng - a.lng) * k, dy = b.lat - a.lat;
    const t = Math.max(0, Math.min(1, ((at.lng - a.lng) * k * dx + (at.lat - a.lat) * dy) / (dx * dx + dy * dy || 1)));
    const p = { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) };
    const d = kmBetween(at, p);
    if (d < best.d) best = { i, p, d };
  }
  const rest = [at, best.p, ...line.slice(best.i + 1)];
  let km = 0;
  for (let i = 1; i < rest.length; i++) km += kmBetween(rest[i - 1], rest[i]);
  return { line: rest, km, offKm: best.d };
}

/** Between two positions, `t` from 0 to 1. */
export const between = (a: LatLng, b: LatLng, t: number): LatLng => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });

/** A delivery zone as the server sends it. */
export interface Zone { id: string; name: string; branchId: string; type: string; polygon: unknown; centerLat: number | null; centerLng: number | null; radiusKm: number | null }
/** The closed outline of a zone as [lng, lat] pairs; a circle becomes 48 corners. Null when the zone has no area. */
export function zoneRing(z: Zone): [number, number][] | null {
  if (z.type === 'POLYGON' && Array.isArray(z.polygon) && z.polygon.length > 2) {
    const ring = z.polygon as [number, number][];
    return [...ring, ring[0]];
  }
  if (z.type !== 'CIRCLE' || z.centerLat == null || z.centerLng == null || z.radiusKm == null) return null;
  const { centerLat, centerLng } = z;
  const lat = (z.radiusKm / 6371) * (180 / Math.PI);
  const lng = lat / Math.cos(rad(centerLat));
  return Array.from({ length: 49 }, (_, i) => { const a = rad((i % 48) * 7.5); return [centerLng + lng * Math.sin(a), centerLat + lat * Math.cos(a)]; });
}

/** Riders with a fresh position, nearest first, in a straight line. Without test and paused riders, as on the website. */
export const nearestRiders = (list: ListRider[], to: LatLng, limit = 5) =>
  list.flatMap((r) => (r.live && (r.state === 'free' || r.state === 'busy') && !r.isTest && !r.suspended ? [{ rider: r, km: kmBetween(r.live, to) }] : []))
    .sort((a, b) => a.km - b.km).slice(0, limit);

// ── Map style ───────────────────────────────────────────────────────────────
/** The free dark style draws roads almost black on black. Same table as the website (components/map/basemap.ts) and the rider app. */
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
/** The day style draws small streets white on near white: a darker edge makes them readable in sunlight. */
export const DAY_ROADS: Record<string, Record<string, unknown>> = {
  road_minor_casing: { 'line-color': '#a9a39b' },
  road_service_track_casing: { 'line-color': '#bdb7ae' },
  bridge_street_casing: { 'line-color': '#a9a39b' },
};

interface StyleLike { layers: { id?: string; type: string; 'source-layer'?: string; paint?: object }[] }
/** Readable roads, no borders of countries and states, and no 3D buildings (slow on cheap phones). Layer names of the two styles do not meet. */
export function slimStyle<T extends StyleLike>(style: T): T {
  return {
    ...style,
    layers: style.layers
      .filter((l) => l['source-layer'] !== 'boundary' && l.type !== 'fill-extrusion')
      .map((l) => { const own = NIGHT_ROADS[l.id ?? ''] ?? DAY_ROADS[l.id ?? '']; return own ? { ...l, paint: { ...l.paint, ...own } } : l; }),
  };
}

// ── Approving a rider ───────────────────────────────────────────────────────
/** A date typed as day, month, year ("02/04/1999") as the server wants it ("1999-04-02"). Null when it is no real date. */
export function dateFromTyped(s: string): string | null {
  const m = /^\s*(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})\s*$/.exec(s);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}
export const dateToTyped = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
