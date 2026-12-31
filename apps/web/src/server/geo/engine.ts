/**
 * Client for our own Valhalla routing engine (VALHALLA_URL). Docs: https://valhalla.github.io/valhalla/api/
 * Every call throws when the engine is absent, slow or answers nonsense; plan.ts turns that into an estimate.
 * Never use this for fees or rider pay: those stay on routeDistance (routing.ts).
 */
import { inIndia, type LatLng } from '@/lib/geo/place';
import { decodePolyline, type RouteOption, type RouteStep } from '@/lib/geo/route';
import { ownJson, RefusedError } from './own-json';

const TIMEOUT_MS = 3000;
/** After a time-out or a dead connection, do not make everybody wait 3 s again. */
const REST_MS = 15_000;
/** Valhalla's own limits for motor_scooter are 50 places and 2500 pairs. */
const MAX_PLACES = 50;
const MAX_LINE_POINTS = 50_000;
/**
 * Valhalla assumes an open road: 37 km/h through Guntur. This brings it to the 25 km/h the site counts on for a scooter in town.
 * shortcut: one factor for every road and hour, replace it with our own finished trips once there are some hundreds.
 */
const TOWN_TIME = 1.5;
const COSTING = { costing: 'motor_scooter', units: 'kilometers' };

let restUntil = 0;

export const engineConfigured = () => !!process.env.VALHALLA_URL;

type Json = Record<string, unknown>;
const bad = (what: string) => new Error(`routing engine: unexpected ${what}`);

function obj(v: unknown, what: string): Json {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(what);
  return v as Json;
}
function list(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) throw bad(what);
  return v;
}
function amount(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw bad(what);
  return v;
}

async function ask(action: string, request: Json): Promise<Json> {
  const base = process.env.VALHALLA_URL;
  if (!base) throw new Error('routing engine: not configured');
  if (Date.now() < restUntil) throw new Error('routing engine: resting after a failure');
  try {
    return obj(await ownJson(`${base.replace(/\/+$/, '')}/${action}`, { ...COSTING, ...request }, TIMEOUT_MS), 'answer');
  } catch (e) {
    // A 4xx is about these places (no road near, too far), not about the engine.
    if (!(e instanceof RefusedError && e.status < 500)) restUntil = Date.now() + REST_MS;
    throw e;
  }
}

/** A place more than 1 km from any road we have is outside our map: better an estimate than a route from the wrong town. */
const place = ({ lat, lng }: LatLng) => ({ lat, lon: lng, search_cutoff: 1000 });

// ─── Lines ───────────────────────────────────────────────────────────────────

/** Points to a Google-style line with 5 decimals. */
export function encodePolyline(points: LatLng[]): string {
  let out = '';
  const last = [0, 0];
  for (const p of points) {
    for (const [axis, value] of [p.lat, p.lng].entries()) {
      const now = Math.round(value * 1e5);
      const d = now - last[axis]!;
      last[axis] = now;
      let v = d < 0 ? ~(d << 1) : d << 1;
      for (; v >= 32; v >>= 5) out += String.fromCharCode((32 | (v & 31)) + 63);
      out += String.fromCharCode(v + 63);
    }
  }
  return out;
}

/** Valhalla lines carry 6 decimals; the shared decoder reads 5. */
function decodeShape(shape: unknown): LatLng[] {
  if (typeof shape !== 'string' || !shape) throw bad('line');
  const points = decodePolyline(shape).map((p) => ({ lat: p.lat / 10, lng: p.lng / 10 }));
  if (points.length > MAX_LINE_POINTS || !points.every(inIndia)) throw bad('line');
  return points;
}

// ─── Routes ──────────────────────────────────────────────────────────────────

/** Valhalla manoeuvre type to our arrow. Ferries, lifts and the like keep "straight": the text says the rest. */
function stepKind(type: unknown): RouteStep['kind'] {
  switch (type) {
    case 1: case 2: case 3: return 'depart';
    case 4: case 5: case 6: return 'arrive';
    case 9: case 18: case 20: case 23: case 37: return 'slight-right';
    case 10: return 'right';
    case 11: return 'sharp-right';
    case 12: case 13: return 'uturn';
    case 14: return 'sharp-left';
    case 15: return 'left';
    case 16: case 19: case 21: case 24: case 38: return 'slight-left';
    case 26: case 27: return 'roundabout';
    default: return 'straight';
  }
}

export interface EngineRoute extends RouteOption {
  polyline: string;
  /** One for each stretch between two of the asked places. */
  legs: { distanceKm: number; durationMin: number }[];
}

function readTrip(value: unknown): EngineRoute {
  const trip = obj(value, 'trip');
  if (trip.units !== undefined && trip.units !== 'kilometers') throw bad('units');
  const line: LatLng[] = [];
  const steps: RouteStep[] = [];
  const legs: EngineRoute['legs'] = [];
  for (const raw of list(trip.legs, 'legs')) {
    const leg = obj(raw, 'leg');
    const summary = obj(leg.summary, 'summary');
    legs.push({ distanceKm: amount(summary.length, 'length'), durationMin: (amount(summary.time, 'time') / 60) * TOWN_TIME });
    const points = decodeShape(leg.shape);
    // A leg starts on the point where the one before it ended.
    const first = Math.max(0, line.length - 1);
    line.push(...(line.length ? points.slice(1) : points));
    for (const m of (leg.maneuvers === undefined ? [] : list(leg.maneuvers, 'steps'))) {
      const step = obj(m, 'step');
      if (typeof step.instruction !== 'string') throw bad('step');
      steps.push({
        text: step.instruction.slice(0, 200),
        kind: stepKind(step.type),
        distanceM: Math.round(amount(step.length, 'step length') * 1000),
        at: Math.min(first + Math.trunc(amount(step.begin_shape_index, 'step start')), line.length - 1)
      });
    }
  }
  if (!legs.length) throw bad('legs');
  return {
    distanceKm: legs.reduce((sum, l) => sum + l.distanceKm, 0),
    durationMin: legs.reduce((sum, l) => sum + l.durationMin, 0),
    polyline: encodePolyline(line),
    steps,
    legs
  };
}

export interface RouteWishes {
  alternatives?: boolean;
  avoidHighways?: boolean;
}

/** Road routes through the places in the given order, best first. */
export async function engineRoutes(points: LatLng[], wishes: RouteWishes = {}): Promise<EngineRoute[]> {
  const answer = await ask('route', {
    locations: points.slice(0, MAX_PLACES).map(place),
    // Valhalla has no alternatives for more than two places.
    ...(wishes.alternatives && points.length === 2 ? { alternates: 2 } : {}),
    // A strong preference: exclude_highways is off in the engine's settings, and could leave no route at all.
    ...(wishes.avoidHighways ? { costing_options: { motor_scooter: { use_highways: 0, use_primary: 0 } } } : {})
  });
  const others = answer.alternates === undefined ? [] : list(answer.alternates, 'alternates').slice(0, 2);
  return [readTrip(answer.trip), ...others.map((a) => readTrip(obj(a, 'alternate').trip))];
}

/** Stops in the quickest order; the first and the last place stay where they are. Four places or more. */
export async function engineOptimized(points: LatLng[]): Promise<{ order: number[]; route: EngineRoute }> {
  const { trip } = await ask('optimized_route', { locations: points.slice(0, MAX_PLACES).map(place) });
  const order = list(obj(trip, 'trip').locations, 'locations').map((l) => obj(l, 'location').original_index as number);
  if (order.length !== points.length || points.some((_, i) => !order.includes(i))) throw bad('order');
  return { order, route: readTrip(trip) };
}

/** A GPS trail laid onto the roads it followed. */
export async function engineMatch(trail: LatLng[]): Promise<EngineRoute> {
  const { trip } = await ask('trace_route', { shape: trail.slice(0, 1000).map(({ lat, lng }) => ({ lat, lon: lng })), shape_match: 'map_snap' });
  return readTrip(trip);
}

/** Minutes and km from every source (row) to every target. Throws when any pair has no road between them. */
export async function engineMatrix(sources: LatLng[], targets: LatLng[]): Promise<{ min: number[][]; km: number[][] }> {
  if (sources.length > MAX_PLACES || targets.length > MAX_PLACES) throw new Error('routing engine: too many places');
  const answer = await ask('sources_to_targets', { sources: sources.map(place), targets: targets.map(place), verbose: false });
  if (answer.units !== undefined && answer.units !== 'kilometers') throw bad('units');
  const table = obj(answer.sources_to_targets, 'matrix');
  const read = (v: unknown) => {
    const rows = list(v, 'matrix').map((row) => list(row, 'matrix').map((n) => amount(n, 'matrix')));
    if (rows.length !== sources.length || rows.some((r) => r.length !== targets.length)) throw bad('matrix');
    return rows;
  };
  return { min: read(table.durations).map((r) => r.map((s) => (s / 60) * TOWN_TIME)), km: read(table.distances) };
}

export type ReachArea = { type: 'Polygon'; coordinates: [number, number][][] } | { type: 'MultiPolygon'; coordinates: [number, number][][][] };

/** The area a scooter can reach from a place in the given minutes, as GeoJSON ([lng, lat]). */
export async function engineReach(from: LatLng, minutes: number): Promise<ReachArea> {
  const answer = await ask('isochrone', { locations: [place(from)], contours: [{ time: minutes / TOWN_TIME }], polygons: true, generalize: 50 });
  const g = obj(obj(list(answer.features, 'area')[0], 'area').geometry, 'area');
  const ring = (v: unknown): [number, number][] => {
    const points = list(v, 'area').map((p) => list(p, 'area').slice(0, 2) as [number, number]);
    if (points.length < 4 || points.length > 5000 || !points.every(([lng, lat]) => typeof lng === 'number' && typeof lat === 'number' && inIndia({ lat, lng }))) throw bad('area');
    return points;
  };
  const polygon = (v: unknown) => list(v, 'area').map(ring);
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: polygon(g.coordinates) };
  if (g.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: list(g.coordinates, 'area').map(polygon) };
  throw bad('area');
}
