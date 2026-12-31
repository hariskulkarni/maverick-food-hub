/**
 * Routes and stop order for people: the road engine when it answers, an honest straight-line estimate when not.
 * For maps and arrival times only. Nothing here may feed a fee, a payout or whether we deliver somewhere.
 */
import { haversineKm } from '@/lib/utils';
import type { LatLng } from '@/lib/geo/place';
import type { PlannedStop, RoutePlan, RouteSource, StopPlan } from '@/lib/geo/route';
import { engineConfigured, engineMatrix, engineRoutes, type RouteWishes } from './engine';

/** Minutes for each straight-line km in town, when there is no road engine. */
export const EST_MIN_PER_KM = 4;
/** Longer than any delivery. Not worth holding up the engine for everybody. */
const MAX_KM = 100;
/** At each stop: park, find the person, hand over. */
export const HANDOVER_MIN = 2;

const round = (n: number, step: number) => Math.round(n / step) * step;
const km2 = (n: number) => Math.round(n * 100) / 100;

export async function planRoute(points: LatLng[], wishes: RouteWishes = {}, label?: string): Promise<RoutePlan> {
  const end = points[points.length - 1]!;
  const destination = { lat: end.lat, lng: end.lng, ...(label ? { label } : {}) };
  const straight = points.slice(1).reduce((sum, p, i) => sum + haversineKm(points[i]!, p), 0);
  if (engineConfigured() && straight <= MAX_KM) {
    try {
      const routes = await engineRoutes(points, wishes);
      return {
        source: 'road',
        routes: routes.map((r) => ({ distanceKm: km2(r.distanceKm), durationMin: round(r.durationMin, 0.5), polyline: r.polyline, steps: r.steps })),
        destination
      };
    } catch {
      // Falls through to the estimate, which says that it is one.
    }
  }
  return { source: 'estimate', routes: [{ distanceKm: km2(straight), durationMin: round(straight * EST_MIN_PER_KM, 0.5), steps: [] }], destination };
}

// ─── Stop order ──────────────────────────────────────────────────────────────

export interface Job {
  assignmentId: string;
  orderNumber: string;
  /** null once the rider has the food. */
  pickup: (LatLng & { label: string }) | null;
  drop: (LatLng & { label: string }) | null;
}

type OrderedStop = PlannedStop & { km: number };

/** 12 orders are 24 stops: well inside one matrix call. The platform allows a rider 10 at most. */
const MAX_JOBS = 12;
/** Partial orders kept at each step. Exact for the usual few orders, a very good guess for many. */
const BEAM = 1000;

/** Quickest order to visit every stop, where stop `after[i]` must come before stop `i`. Row 0 of `min` is the start; stop i is row i + 1. */
export function bestOrder(min: number[][], after: (number | null)[]): number[] {
  let front = [{ seen: 0, last: -1, cost: 0, path: [] as number[] }];
  for (let step = 0; step < after.length; step++) {
    const next = new Map<string, (typeof front)[number]>();
    for (const f of front) {
      after.forEach((first, i) => {
        if (f.seen & (1 << i) || (first !== null && !(f.seen & (1 << first)))) return;
        // The tiny extra counts early minutes for everybody still waiting: of two equal orders, the one that drops on the way wins.
        const cost = f.cost + min[f.last + 1]![i + 1]! * (1 + 1e-6 * (after.length - step));
        const seen = f.seen | (1 << i);
        const known = next.get(`${seen}:${i}`);
        if (!known || cost < known.cost) next.set(`${seen}:${i}`, { seen, last: i, cost, path: [...f.path, i] });
      });
    }
    front = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, BEAM);
  }
  return front[0]?.path ?? [];
}

/** Every stop in the best order with its arrival time and the km ridden by then. */
export async function orderStops(from: LatLng, jobs: Job[]): Promise<{ source: RouteSource; stops: OrderedStop[] }> {
  const stops: Omit<PlannedStop, 'etaMin'>[] = [];
  const after: (number | null)[] = [];
  for (const j of jobs.slice(0, MAX_JOBS)) {
    const base = { assignmentId: j.assignmentId, orderNumber: j.orderNumber };
    if (j.pickup) {
      after.push(null);
      stops.push({ ...base, ...j.pickup, type: 'pickup' });
    }
    if (j.drop) {
      after.push(j.pickup ? stops.length - 1 : null);
      stops.push({ ...base, ...j.drop, type: 'drop' });
    }
  }
  if (!stops.length) return { source: 'estimate', stops: [] };

  const places = [from, ...stops];
  let source: RouteSource = 'estimate';
  let km = places.map((a) => places.map((b) => haversineKm(a, b)));
  let min = km.map((row) => row.map((d) => d * EST_MIN_PER_KM));
  if (engineConfigured()) {
    try {
      ({ km, min } = await engineMatrix(places, places));
      source = 'road';
    } catch {
      // Keep the estimate.
    }
  }

  let at = 0;
  let clock = 0;
  let ridden = 0;
  const ordered = bestOrder(min, after).map((i) => {
    clock += min[at]![i + 1]!;
    ridden += km[at]![i + 1]!;
    at = i + 1;
    const stop = { ...stops[i]!, etaMin: Math.round(clock), km: km2(ridden) };
    clock += HANDOVER_MIN;
    return stop;
  });
  return { source, stops: ordered };
}

export async function planStops(from: LatLng, jobs: Job[]): Promise<StopPlan> {
  const { source, stops } = await orderStops(from, jobs);
  const last = stops[stops.length - 1];
  const line = source === 'road' && last ? await roadLine([from, ...stops]) : undefined;
  return {
    source,
    stops: stops.map(({ km: _km, ...stop }) => stop),
    totalKm: last?.km ?? 0,
    totalMin: last?.etaMin ?? 0,
    ...(line ? { polyline: line } : {})
  };
}

/** The road line through the places, or nothing. Never a straight one. */
export async function roadLine(points: LatLng[]): Promise<string | undefined> {
  return (await planRoute(points)).routes[0]!.polyline;
}
