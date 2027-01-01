/** Route shapes from the server. Copied from apps/web/src/lib/geo/route.ts: keep the two the same. */
import type { LatLng } from './geo';

/** `road`: our route service. `estimate`: straight-line guess, so there is no line and there are no steps. */
export type RouteSource = 'road' | 'estimate';

export interface RouteStep {
  /** What to do, in plain English: "Turn left onto Brodipet Main Road." */
  text: string;
  /** Turn kind, for the arrow and for phrases in other languages. */
  kind: 'depart' | 'straight' | 'left' | 'right' | 'slight-left' | 'slight-right' | 'sharp-left' | 'sharp-right' | 'uturn' | 'roundabout' | 'arrive';
  /** Metres from this step to the next one. */
  distanceM: number;
  /** Index into the decoded line where this step starts. */
  at: number;
}

export interface RouteOption {
  distanceKm: number;
  durationMin: number;
  /** Google-style encoded line, 5 decimals. Absent for an estimate. */
  polyline?: string;
  steps: RouteStep[];
}

export interface RoutePlan {
  source: RouteSource;
  /** Best first. Always at least one. */
  routes: RouteOption[];
  destination: LatLng & { label?: string };
  /** Before pickup: the way from the restaurant to the customer. */
  onward?: RoutePlan;
}

export interface PlannedStop extends LatLng {
  assignmentId: string;
  orderNumber: string;
  type: 'pickup' | 'drop';
  label: string;
  /** Minutes from now until the rider gets there. */
  etaMin: number;
}

export interface StopPlan {
  source: RouteSource;
  stops: PlannedStop[];
  totalKm: number;
  totalMin: number;
  polyline?: string;
}

/** Decodes an encoded line (5 decimals) to points. */
export function decodePolyline(line: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0;
  const pos = [0, 0];
  while (i < line.length) {
    for (const axis of [0, 1]) {
      let shift = 0;
      let value = 0;
      let byte: number;
      do {
        byte = line.charCodeAt(i++) - 63;
        value |= (byte & 31) << shift;
        shift += 5;
      } while (byte >= 32);
      pos[axis] += value & 1 ? ~(value >> 1) : value >> 1;
    }
    out.push({ lat: pos[0] / 1e5, lng: pos[1] / 1e5 });
  }
  return out;
}
