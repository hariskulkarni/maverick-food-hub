/** What the riders map and lists load. Everything stops when the screen is not in front (useLoad). */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { api } from './api';
import { decodeLine, remaining, riderList, type FleetRider, type KnownRider, type LastPlace, type LatLng, type Snapshot, type Zone } from './map-core';
import type { DirectoryRider } from './map-riders';
import { useSession } from './session';
import { useLoad } from './use-load';

/** r: a restaurant's own riders and orders. p: the whole platform. */
export type Scope = 'r' | 'p';
export interface WaitingOrder { id: string; code: string; branchName: string; pickup: LatLng | null; drop: LatLng | null }
export interface MapExtras { now: number; branches: (LatLng & { id: string; name: string })[]; waitingOrders: WaitingOrder[]; zones: Zone[] }

export interface Asked { ending: string; at: string }
export interface Roster {
  isGroup: boolean;
  /** Numbers asked in the last 7 days: the last 4 digits, whether or not a rider has the number. */ asked: Asked[];
  riders: {
    id: string; name: string | null; phone: string | null; isOnline: boolean; rating: number; totalDeliveries: number; vehicleType: string | null; vehicleNumber: string | null;
    approvedAt: string | null; /** Dedicated to the active restaurant, not to another one of the group. */ own: boolean; restaurantName: string | null;
  }[];
  dispatch: { riderDispatchMode: 'FLEET_ONLY' | 'DEDICATED_ONLY' | 'DEDICATED_FIRST'; fleetFallbackMinutes: number };
}
export interface Application {
  id: string; name: string; phone: string; vehicleType: string; vehicleNumber: string | null; preferredZone: string | null; notes: string | null; restaurantName: string | null;
  agreementVersion: string | null; agreementAt: string | null; createdAt: string; /** Only for a super admin. */ dateOfBirth?: string | null;
}
export interface Directory { riders: DirectoryRider[]; applications: Application[] }
export const ROSTER = '/api/app/admin/riders/roster';
export const DIRECTORY = '/api/app/admin/riders/platform';

export interface Sos {
  id: string; riderId: string; rider: { name: string | null; phone: string | null }; status: 'ACTIVE' | 'RESOLVED' | 'CANCELLED';
  lat: number | null; lng: number | null; note: string | null; triggeredAt: string; resolvedAt: string | null;
  resolvedNote?: string | null; delivery?: { staffReached: number; contactsReached: number; contactsConfigured: number; acknowledgedAt: string | null };
}
export interface Incident { id: string; rider: { name: string | null; phone: string | null }; type: string; status: string; description: string; createdAt: string }

/** The time, for ages on the screen. Stands still while the screen is not in front. */
export function useNow(everyMs = 5000) {
  const [now, set] = useState(() => Date.now());
  useFocusEffect(useCallback(() => {
    const tick = () => { if (AppState.currentState === 'active') set(Date.now()); };
    tick();
    const t = setInterval(tick, everyMs);
    return () => clearInterval(t);
  }, [everyMs]));
  return now;
}

export function useSos(scope: Scope, { all, everyMs = 15_000 }: { all?: boolean; everyMs?: number } = {}) {
  const { me } = useSession();
  const may = all || scope === 'r' || !!me?.can.includes('riders:read');
  const load = useLoad<{ alerts?: Sos[]; sosAlerts?: Sos[]; incidents?: Incident[] }>(!may ? null : scope === 'r' ? '/api/admin/rider-safety' : `/api/platform/rider-sos${all ? '' : '?status=ACTIVE'}`, { everyMs, on: 'riders' });
  const alerts = load.data?.alerts ?? load.data?.sosAlerts ?? [];
  return { load, alerts, active: alerts.filter((a) => a.status === 'ACTIVE'), incidents: load.data?.incidents ?? [] };
}

const NONE: KnownRider[] = [];
const NOWHERE: LastPlace[] = [];
/** `showLast`: also the last places of off-duty riders, which the server gives to platform staff only. */
export function useFleet(scope: Scope, showLast = false) {
  const { me } = useSession();
  const live = useLoad<Snapshot>(scope === 'p' ? '/api/platform/riders/live' : '/api/admin/live/riders', { everyMs: 4000 });
  const extras = useLoad<MapExtras>(scope === 'p' ? '/api/app/admin/riders/platform/live' : '/api/app/admin/riders/live', { everyMs: 30_000, on: 'orders' });
  const roster = useLoad<Roster>(scope === 'r' ? ROSTER : null, { everyMs: 30_000, on: 'riders' });
  const directory = useLoad<Directory>(scope === 'p' && me?.can.includes('riders:read') ? DIRECTORY : null, { everyMs: 30_000, on: ['riders', 'approvals'] });
  const last = useLoad<{ riders: LastPlace[] }>(scope === 'p' && showLast ? '/api/platform/riders/last-known' : null, { everyMs: 60_000 });
  // The server's clock, so that a phone with a wrong clock does not show an old position as new.
  const now = useNow() + (extras.data && extras.at ? extras.data.now - extras.at : 0);

  const known = useMemo<KnownRider[]>(() =>
    roster.data?.riders.map((r) => ({ id: r.id, name: r.name, phone: r.phone, isOnline: r.isOnline, vehicle: r.vehicleNumber }))
    ?? directory.data?.riders.filter((r) => r.active).map((r) => ({ id: r.id, name: r.user.name, phone: r.user.phone, isOnline: r.isOnline, vehicle: r.vehicleNumber }))
    ?? NONE, [roster.data, directory.data]);
  const riders = useMemo(() => (live.data ? riderList(live.data, known, now, scope === 'p', last.data?.riders ?? NOWHERE) : []), [live.data, known, now, scope, last.data]);
  return { live, extras, last, riders, now, applications: directory.data?.applications.length ?? 0, reloadAll: () => { void live.reload(); void extras.reload(); } };
}

interface Plan { source: string; routes: { distanceKm: number; durationMin: number; polyline?: string }[] }
export interface RiderRoute { line: LatLng[]; km: number; min: number; /** A straight line, not a road route. */ estimate: boolean }
const REPLAN_MS = 30_000;
const MIN_REPLAN_MS = 10_000;
const OFF_ROUTE_KM = 0.1;

/** The road from a rider to the end of the current leg. Asked again every 30 seconds, or sooner when the rider left the road. */
export function useRiderRoute(rider: FleetRider | null): RiderRoute | null {
  const key = rider?.dest ? `${rider.riderId}:${rider.dest.lat},${rider.dest.lng}` : null;
  const [plan, setPlan] = useState<{ key: string; line: LatLng[]; km: number; min: number; estimate: boolean } | null>(null);
  const latest = useRef(rider);
  const asked = useRef<{ key: string; at: number; line: LatLng[] } | null>(null);
  useEffect(() => { latest.current = rider; }, [rider]);

  useFocusEffect(useCallback(() => {
    if (!key) return;
    let on = true;
    const ask = async () => {
      const r = latest.current;
      if (!r?.dest || AppState.currentState !== 'active') return;
      const last = asked.current?.key === key ? asked.current : null;
      const age = last ? Date.now() - last.at : Infinity;
      if (age < MIN_REPLAN_MS || (age < REPLAN_MS && last!.line.length > 1 && remaining(last!.line, r).offKm < OFF_ROUTE_KM)) return;
      const dest = r.dest;
      asked.current = { key, at: Date.now(), line: last?.line ?? [] };
      try {
        const p = await api<Plan>('/api/geo/route', { json: { points: [{ lat: r.lat, lng: r.lng }, { lat: dest.lat, lng: dest.lng }] } });
        const best = p.routes[0];
        if (!on || !best) return;
        const line = best.polyline ? decodeLine(best.polyline) : [{ lat: r.lat, lng: r.lng }, dest];
        asked.current = { key, at: Date.now(), line };
        setPlan({ key, line, km: best.distanceKm, min: best.durationMin, estimate: p.source === 'estimate' });
      } catch { /* the last route stays; the next try is soon */ }
    };
    void ask();
    const t = setInterval(ask, 5000);
    return () => { on = false; clearInterval(t); };
  }, [key]));

  return useMemo(() => {
    if (!rider || !plan || plan.key !== key) return null;
    const rest = remaining(plan.line, rider);
    const whole = remaining(plan.line, plan.line[0]).km;
    const share = whole > 0 ? Math.min(1, rest.km / whole) : 0;
    return { line: rest.line, km: plan.km * share, min: Math.max(1, Math.round(plan.min * share)), estimate: plan.estimate };
  }, [rider, plan, key]);
}
