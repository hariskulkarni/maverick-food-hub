/**
 * The road route to one stop: loads it, keeps the last one on the phone for when the
 * signal drops, follows the rider along it, and asks for a new one after they leave it.
 * Positions used here stay on the phone, except the start point sent with a route request.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { ApiError } from './api';
import type { LatLng } from './geo';
import {
  advance,
  atStop,
  OFF_ROUTE_FIXES,
  REROUTE_EVERY_MS,
  REROUTE_SOON_MS,
  routeEta,
  toTrack,
  type Fix,
  type Progress,
  type Track,
} from './guidance';
import { decodePolyline, type RoutePlan } from './route';
import { readCache, writeCache } from './training-cache';

const CACHE_KEY = 'active_route';
/** Kept on the phone: enough for a rider with two or three orders. */
const MAX_SAVED = 4;
/** No position for this long means the phone lost its satellites. */
const GPS_SILENT_MS = 10_000;
/** Slower than this, the direction the phone reports is noise. */
const MOVING_MPS = 3;

interface SavedRoute {
  key: string;
  plan: RoutePlan;
  from: LatLng;
}

async function savedRoutes(): Promise<SavedRoute[]> {
  const data = (await readCache<unknown>(CACHE_KEY))?.data;
  return Array.isArray(data) ? data : [];
}

async function saveRoute(route: SavedRoute): Promise<void> {
  const others = (await savedRoutes()).filter((r) => r.key !== route.key);
  writeCache(CACHE_KEY, [route, ...others].slice(0, MAX_SAVED));
}

/**
 * Forget the saved routes, which hold the customer's location, once the job is over.
 * With a job, only the other jobs' routes stay. Without one, nothing does.
 */
export async function clearSavedRoute(assignmentId?: string): Promise<void> {
  const keep = assignmentId
    ? (await savedRoutes()).filter((r) => !r.key.startsWith(`${assignmentId}:`) && !r.key.startsWith('place:'))
    : [];
  writeCache(CACHE_KEY, keep);
}

/** A position every second or so for guidance. Never sent anywhere: lib/use-rider-location.ts does the sharing. */
function useGuidePosition(enabled: boolean): Fix | null {
  const [fix, setFix] = useState<Fix | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let sub: Location.LocationSubscription | null = null;
    let silent: ReturnType<typeof setTimeout> | undefined;
    Location.watchPositionAsync(
      // No distance filter: at a red light the speed must go to 0, and silence must mean no signal.
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
      ({ coords }) => {
        if (stopped) return;
        const speed = coords.speed != null && coords.speed >= 0 ? coords.speed : null;
        setFix({
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: coords.accuracy ?? undefined,
          speedKph: speed == null ? undefined : speed * 3.6,
          // Android reports exactly 0 when it does not know the direction.
          heading: speed != null && speed >= MOVING_MPS && coords.heading ? coords.heading : undefined,
        });
        clearTimeout(silent);
        silent = setTimeout(() => setFix((f) => f && { lat: f.lat, lng: f.lng, accuracy: Infinity }), GPS_SILENT_MS);
      }
    ).then(
      (s) => {
        if (stopped) s.remove();
        else sub = s;
      },
      () => {} // The slower position of the screen is still there.
    );
    return () => {
      stopped = true;
      clearTimeout(silent);
      sub?.remove();
      setFix(null);
    };
  }, [enabled]);
  return fix;
}

export function useRiderRoute({
  routeKey,
  position,
  to,
  fetchRoute,
}: {
  /** Changes when the stop changes. Null while there is nowhere to go. */
  routeKey: string | null;
  position: Fix | null;
  /** The stop, for a straight-line guess until the server answers. */
  to: LatLng | null;
  fetchRoute: (from: LatLng) => Promise<RoutePlan>;
}) {
  const [guiding, setGuiding] = useState(false);
  const rider = useGuidePosition(guiding) ?? position;

  const [saved, setSaved] = useState<(SavedRoute & { track: Track | null }) | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const lastTry = useRef({ key: '', at: 0, wait: 0 });
  const fetchRef = useRef(fetchRoute);
  useEffect(() => {
    fetchRef.current = fetchRoute;
  });

  const route = saved?.key === routeKey ? saved : null;
  const track = route?.track ?? null;

  // The route saved on the phone, at once.
  useEffect(() => {
    if (!routeKey) return;
    let live = true;
    void savedRoutes().then((all) => {
      const old = all.find((r) => r.key === routeKey);
      if (!live || !old) return;
      setSaved((s) => (s?.key === routeKey ? s : { ...old, track: toTrack(old.plan) }));
    });
    return () => {
      live = false;
    };
  }, [routeKey]);

  useEffect(() => {
    setProgress((p) => (track && rider ? advance(p, track, rider) : null));
  }, [track, rider]);

  // Standing still brings no new position, so look again now and then.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), REROUTE_SOON_MS);
    return () => clearInterval(t);
  }, []);

  const needsRoute = !track || (progress?.track === track && progress.offCount >= OFF_ROUTE_FIXES);
  useEffect(() => {
    if (!routeKey || !rider || !needsRoute) return;
    const now = Date.now();
    if (lastTry.current.key === routeKey && now - lastTry.current.at < lastTry.current.wait) return;
    const mine = { key: routeKey, at: now, wait: REROUTE_EVERY_MS };
    lastTry.current = mine;
    const from = { lat: rider.lat, lng: rider.lng };
    fetchRef.current(from).then(
      (plan) => {
        if (lastTry.current !== mine) return;
        const next = { key: routeKey, plan, from };
        const nextTrack = toTrack(plan);
        if (nextTrack) mine.wait = REROUTE_SOON_MS;
        // A guess never replaces a road line the rider can see.
        if (!nextTrack && track) {
          setFailedKey(routeKey);
          return;
        }
        setFailedKey(null);
        setSaved({ ...next, track: nextTrack });
        void saveRoute(next);
      },
      (e) => {
        if (lastTry.current !== mine) return;
        if (e instanceof ApiError && e.status === 0) mine.wait = REROUTE_SOON_MS;
        setFailedKey(routeKey);
      }
    );
  }, [routeKey, rider, needsRoute, track, tick]);

  const destination = route?.plan.destination ?? to;
  const onward = route?.plan.onward?.routes[0];
  const onwardLine = useMemo(() => (onward?.polyline ? decodePolyline(onward.polyline) : null), [onward]);
  return {
    rider,
    track,
    progress: progress?.track === track ? progress : null,
    destination,
    /** Metres to the pin once the rider is at the stop. */
    atStopM: routeKey ? atStop(rider, destination) : null,
    eta: routeKey ? routeEta(route?.plan ?? null, route?.from ?? null, progress?.track === track ? progress : null, rider, to) : null,
    /** Before pickup: from the restaurant to the customer. */
    onward: onward ? { km: onward.distanceKm, estimate: route?.plan.onward?.source !== 'road', line: onwardLine } : null,
    /** The last request did not bring a road route. */
    failed: !!routeKey && failedKey === routeKey,
    guiding: guiding && !!track,
    setGuiding,
  };
}
