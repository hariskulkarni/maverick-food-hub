import { computeEta } from '@/server/eta';
import { haversineKm } from '@/lib/utils';
import type { LatLng } from './place';
import { decodePolyline, type RoutePlan } from './route';

/** One stretch of road. An estimate never has a line. */
export interface Leg { km: number; min: number; estimate: boolean; line: LatLng[] | null }

/** Road time between two points for staff screens. Falls back to a straight-line estimate, marked as one. */
export async function fetchLeg(from: LatLng, to: LatLng): Promise<Leg> {
  try {
    const points = [from, to].map(({ lat, lng }) => ({ lat, lng }));
    const r = await fetch('/api/geo/route', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points }) });
    if (!r.ok) throw new Error(`status ${r.status}`);
    const plan = (await r.json()) as RoutePlan;
    const best = plan.routes[0]!;
    const estimate = plan.source !== 'road';
    return { km: best.distanceKm, min: best.durationMin, estimate, line: !estimate && best.polyline ? decodePolyline(best.polyline) : null };
  } catch {
    return { km: haversineKm(from, to), min: computeEta(from, to) ?? 0, estimate: true, line: null };
  }
}
