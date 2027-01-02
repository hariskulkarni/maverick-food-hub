/** Rules of the settings screens. No React here: the website's tests run this file (apps/web/tests/unit/admin-app-settings-rules.test.ts). */
import { kmBetween, type LatLng } from './map-core';
import { amountOf, DAYS, timeText } from './menu-rules';

// ── Opening hours ───────────────────────────────────────────────────────────
export interface Day { dayOfWeek: number; openMin: number; closeMin: number; closed: boolean }
/** Monday first, as people read a week. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
const day = (dayOfWeek: number, openMin = 660, closeMin = 1380, closed = false): Day => ({ dayOfWeek, openMin, closeMin, closed });
/** The seven days as saved. A day without a row, or with 0 to 0, is closed; switched on again it starts at 11 AM to 11 PM. */
export const weekOf = (hours: { dayOfWeek: number; openMin: number; closeMin: number }[]): Day[] =>
  WEEK.map((d) => { const h = hours.find((x) => x.dayOfWeek === d); return h && h.openMin !== h.closeMin ? day(d, h.openMin, h.closeMin) : day(d, 660, 1380, true); });
export const WEEK_PRESETS: { name: string; week: Day[] }[] = [
  { name: '11 AM to 11 PM, every day', week: WEEK.map((d) => day(d)) },
  { name: 'Closed on Mondays', week: WEEK.map((d) => day(d, 660, 1380, d === 1)) },
  { name: 'Until 1 AM on Friday and Saturday', week: WEEK.map((d) => day(d, 660, d === 5 || d === 6 ? 60 : 1380)) },
];
export const dayText = (d: Day) => (d.closed ? 'Closed' : `${timeText(d.openMin)} to ${timeText(d.closeMin)}`);
export const nextDay = (d: Day) => !d.closed && d.closeMin < d.openMin;
export const badDay = (week: Day[]) => week.find((d) => !d.closed && d.openMin === d.closeMin);
/** The week in one line, for the list. */
export function weekText(week: Day[]): string {
  const open = week.filter((d) => !d.closed);
  if (!open.length) return 'Closed all week';
  if (new Set(open.map(dayText)).size > 1) return `Open ${open.length} of 7 days, different hours`;
  const shut = week.filter((d) => d.closed);
  return dayText(open[0]) + (shut.length === 0 ? ', every day' : shut.length === 1 ? `, closed on ${DAYS[shut[0].dayOfWeek]}` : `, ${open.length} days a week`);
}

// ── Numbers typed in a form ─────────────────────────────────────────────────
/** What is wrong with a typed number, or null. */
export function numberProblem(text: string, min: number, max: number, whole = false): string | null {
  const n = amountOf(text);
  return n === null || (whole && !Number.isInteger(n)) ? (whole ? 'Type a whole number.' : 'Type a number.') : n < min || n > max ? `Type ${min} to ${max}.` : null;
}

export const HEX = /^#[0-9a-fA-F]{6}$/;

// ── Delivery zones ──────────────────────────────────────────────────────────
export type LngLat = [number, number];
export type ZoneType = 'POLYGON' | 'CIRCLE' | 'PINCODE';
/** A zone as the server keeps it: charges and subtotals in paise, a charge of -1 means no delivery, `minOrder` in rupees. */
export interface ZoneRow {
  id: string; branchId: string; name: string; type: ZoneType; priority: number; isActive: boolean; isDefault: boolean; polygon: LngLat[] | null;
  centerLat: number | null; centerLng: number | null; radiusKm: number | null; pincodes: string[];
  feeBrackets: { minSubtotal: number; charge: number }[] | null; distanceTiers: { uptoKm: number; charge: number }[] | null; minOrder: string | number | null; etaMinutes: number | null;
}
export interface ZoneForm {
  name: string; type: ZoneType; priority: string; isActive: boolean; isDefault: boolean; polygon: LngLat[]; center: LatLng | null; radiusKm: string; pincodes: string[];
  brackets: { from: string; charge: string; none: boolean }[]; tiers: { upto: string; charge: string }[]; minOrder: string; eta: string;
}
const rupees = (paise: number) => String(paise / 100);
const paise = (text: string) => Math.round(Number(text || 0) * 100);

export const zoneForm = (z: ZoneRow | null, center: LatLng | null): ZoneForm => ({
  name: z?.name ?? '', type: z?.type ?? 'POLYGON', priority: String(z?.priority ?? 100), isActive: z?.isActive ?? true, isDefault: z?.isDefault ?? false, polygon: z?.polygon ?? [],
  center: z?.centerLat != null && z.centerLng != null ? { lat: z.centerLat, lng: z.centerLng } : center, radiusKm: z?.radiusKm != null ? String(Number(z.radiusKm.toFixed(2))) : '',
  pincodes: z?.pincodes ?? [], brackets: (z?.feeBrackets ?? []).map((b) => ({ from: rupees(b.minSubtotal), charge: b.charge < 0 ? '' : rupees(b.charge), none: b.charge < 0 })),
  tiers: (z?.distanceTiers ?? []).map((t) => ({ upto: String(t.uptoKm), charge: rupees(t.charge) })), minOrder: z?.minOrder != null ? String(Number(z.minOrder)) : '', eta: z?.etaMinutes != null ? String(z.etaMinutes) : '',
});

/** Why this zone cannot be saved yet, or null. */
export function zoneProblem(f: ZoneForm, isNew: boolean): string | null {
  const wrong = (text: string) => !!text && amountOf(text) === null;
  return !f.name.trim() ? 'Give the zone a name.'
    : f.type === 'POLYGON' && f.polygon.length < 3 ? 'Put at least 3 corners on the map.'
    : f.type === 'POLYGON' && crossesItself(f.polygon) ? 'The edges of the area cross each other. Move or remove a corner.'
    : f.type === 'CIRCLE' && !f.center ? 'Press the map where the middle of the circle is.'
    : f.type === 'CIRCLE' && !(Number(amountOf(f.radiusKm)) > 0) ? 'Type how far the circle reaches in km.'
    : f.type === 'PINCODE' && !f.pincodes.length ? 'Add at least one PIN code.'
    : !isNew && !f.brackets.length ? 'Add at least one delivery charge. Without one, every delivery is refused.'
    : f.brackets.some((b) => wrong(b.from) || (!b.none && amountOf(b.charge) === null)) ? 'A delivery charge is not complete. Type 0 for free delivery.'
    : new Set(f.brackets.map((b) => paise(b.from))).size < f.brackets.length ? 'Two delivery charges start at the same order amount.'
    : f.tiers.some((t) => !(Number(amountOf(t.upto)) > 0) || amountOf(t.charge) === null) ? 'An extra charge for distance is not complete.'
    : wrong(f.minOrder) ? 'The smallest order is not a number.'
    : f.eta && (Number(f.eta) < 1 || Number(f.eta) > 1440) ? 'The delivery time is 1 to 1440 minutes.'
    : Number(f.priority || 0) > 100_000 ? 'The order number is too large.'
    : null;
}

export const zoneBody = (f: ZoneForm, branchId: string) => ({
  branchId, name: f.name.trim(), type: f.type, priority: Number(f.priority || 0), isActive: f.isActive, isDefault: f.isDefault,
  polygon: f.type === 'POLYGON' ? f.polygon : null, pincodes: f.type === 'PINCODE' ? f.pincodes : [],
  centerLat: f.type === 'CIRCLE' ? f.center!.lat : null, centerLng: f.type === 'CIRCLE' ? f.center!.lng : null, radiusKm: f.type === 'CIRCLE' ? Number(f.radiusKm) : null,
  feeBrackets: f.brackets.map((b) => ({ minSubtotal: paise(b.from), charge: b.none ? -1 : paise(b.charge) })),
  distanceTiers: f.tiers.map((t) => ({ uptoKm: Number(t.upto), charge: paise(t.charge) })),
  minOrder: f.minOrder ? Number(f.minOrder) : null, etaMinutes: f.eta ? Number(f.eta) : null,
});

/** PIN codes out of a typed or pasted text, and the ones that are none. */
export function pinCodes(text: string): { good: string[]; bad: string[] } {
  const all = [...new Set(text.split(/[\s,;]+/).filter(Boolean))];
  return { good: all.filter((p) => /^[1-9]\d{5}$/.test(p)), bad: all.filter((p) => !/^[1-9]\d{5}$/.test(p)) };
}

// The sums below are the website's (src/lib/geo and src/server/delivery/geo-util.ts); a test holds them together.
export function ringAreaKm2(ring: LngLat[]): number {
  const rad = Math.PI / 180;
  let sum = 0;
  ring.forEach(([lng, lat], i) => {
    const [lng2, lat2] = ring[(i + 1) % ring.length];
    sum += (lng2 - lng) * rad * (2 + Math.sin(lat * rad) + Math.sin(lat2 * rad));
  });
  return Math.abs((sum * 6371 * 6371) / 2);
}
export const toLatLng = ([lng, lat]: LngLat): LatLng => ({ lat, lng });
export const edgeKm = (ring: LngLat[]) => ring.reduce((km, p, i) => km + kmBetween(toLatLng(p), toLatLng(ring[(i + 1) % ring.length])), 0);

const side = (a: LngLat, b: LngLat, c: LngLat) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
export const crossesItself = (ring: LngLat[]) => ring.some((a, i) => {
  const b = ring[(i + 1) % ring.length];
  return ring.some((c, j) => { const d = ring[(j + 1) % ring.length]; return j > i + 1 && side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0; });
});

export type ZoneArea = Pick<ZoneRow, 'type' | 'polygon' | 'centerLat' | 'centerLng' | 'radiusKm' | 'pincodes'>;
export function zoneContains(z: ZoneArea, at: LatLng & { pincode?: string }): boolean {
  if (z.type === 'PINCODE') return !!at.pincode && z.pincodes.includes(at.pincode);
  if (z.type === 'CIRCLE') return z.centerLat != null && z.centerLng != null && z.radiusKm != null && kmBetween(at, { lat: z.centerLat, lng: z.centerLng }) <= z.radiusKm;
  const ring = z.polygon ?? [];
  let inside = false;
  for (let i = 0, j = ring.length - 1; ring.length > 2 && i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > at.lat !== yj > at.lat && at.lng < ((xj - xi) * (at.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

interface Geo { type?: string; features?: Geo[]; geometry?: Geo; coordinates?: unknown }
/** The largest area in the road service's answer, with few enough corners to change by hand. Null when there is none. */
export function suggestedRing(geo: unknown): LngLat[] | null {
  const rings: LngLat[][] = [];
  const visit = (g: Geo | null | undefined) => {
    if (g?.type === 'FeatureCollection') g.features?.forEach(visit);
    else if (g?.type === 'Feature') visit(g.geometry);
    else if (g?.type === 'Polygon') rings.push((g.coordinates as LngLat[][])[0] ?? []);
    else if (g?.type === 'MultiPolygon') (g.coordinates as LngLat[][][]).forEach((p) => rings.push(p[0] ?? []));
  };
  visit(geo as Geo);
  const best = rings.filter((r) => r.length > 3).sort((a, b) => ringAreaKm2(b) - ringAreaKm2(a))[0];
  if (!best) return null;
  const few = simplify(best, 0.001).slice(0, -1);
  return few.length > 2 ? few : best.slice(0, -1);
}
/** Leaves out corners that are closer than `limit` degrees to the line without them (Douglas-Peucker). */
function simplify(line: LngLat[], limit: number): LngLat[] {
  const [a, b] = [line[0], line[line.length - 1]];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  let far = 0, at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const t = Math.max(0, Math.min(1, ((line[i][0] - a[0]) * dx + (line[i][1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(line[i][0] - a[0] - t * dx, line[i][1] - a[1] - t * dy);
    if (d > far) { far = d; at = i; }
  }
  return far > limit ? [...simplify(line.slice(0, at + 1), limit).slice(0, -1), ...simplify(line.slice(at), limit)] : [a, b];
}

/** The areas as a GeoJSON file. PIN code zones have no area and stay out. */
export const zonesToGeoJson = (zones: (ZoneArea & { name: string })[]) => ({
  type: 'FeatureCollection',
  features: zones.flatMap((z): object[] =>
    z.type === 'POLYGON' && z.polygon?.length ? [{ type: 'Feature', properties: { name: z.name }, geometry: { type: 'Polygon', coordinates: [[...z.polygon, z.polygon[0]]] } }]
    : z.type === 'CIRCLE' && z.centerLat != null && z.centerLng != null ? [{ type: 'Feature', properties: { name: z.name, radiusKm: z.radiusKm }, geometry: { type: 'Point', coordinates: [z.centerLng, z.centerLat] } }]
    : []),
});

const amount = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;
/** What delivery costs in a zone, in one line. */
export function feeText(z: Pick<ZoneRow, 'feeBrackets' | 'distanceTiers'>): string {
  const list = [...(z.feeBrackets ?? [])].sort((a, b) => a.minSubtotal - b.minSubtotal);
  if (!list.length) return 'No delivery charge set, so every delivery is refused';
  const one = (c: number) => (c < 0 ? 'no delivery' : c === 0 ? 'free' : amount(c));
  return list.map((b) => (b.minSubtotal === 0 ? one(b.charge) : `${one(b.charge)} from ${amount(b.minSubtotal)}`)).join(', ') + (z.distanceTiers?.length ? ', plus a charge for distance' : '');
}

// ── Ready delivery areas of the guided setup (the website's src/lib/onboarding/delivery-presets.ts) ──
export interface PresetValues { radiusKm: number; baseFee: number; slabs: { uptoKm: number; fee: number }[]; freeAbove: number | null; minOrder: number | null; etaMinutes: number }
export const presetBody = (p: PresetValues, branch: { id: string } & LatLng, name: string) => ({
  branchId: branch.id, name, type: 'CIRCLE' as const, centerLat: branch.lat, centerLng: branch.lng, radiusKm: p.radiusKm, isActive: true, isDefault: false,
  feeBrackets: [{ minSubtotal: 0, charge: Math.round(p.baseFee * 100) }, ...(p.freeAbove ? [{ minSubtotal: Math.round(p.freeAbove * 100), charge: 0 }] : [])],
  distanceTiers: [...p.slabs].sort((a, b) => a.uptoKm - b.uptoKm).map((s) => ({ uptoKm: s.uptoKm, charge: Math.round(s.fee * 100) })), minOrder: p.minOrder, etaMinutes: p.etaMinutes,
});
/** What a customer pays at this distance and order amount; null outside the area. */
export function previewFee(p: PresetValues, km: number, subtotal: number): { fee: number; belowMinimum: boolean } | null {
  if (km > p.radiusKm) return null;
  const base = p.freeAbove && subtotal >= p.freeAbove ? 0 : p.baseFee;
  const slab = [...p.slabs].sort((a, b) => a.uptoKm - b.uptoKm).find((s) => km <= s.uptoKm);
  return { fee: base + (slab?.fee ?? 0), belowMinimum: p.minOrder != null && subtotal < p.minOrder };
}
