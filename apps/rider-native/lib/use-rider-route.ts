/**
 * The road route to one stop: loads it, keeps the last one on the phone for when the
 * signal drops, follows the rider along it, and asks for a new one after they leave it.
 * Positions used here stay on the phone, except the start point sent with a route request.
 */
import { useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import type { LatLng } from './geo';
import {
  advance,
  OFF_ROUTE_FIXES,
  REROUTE_EVERY_MS,
  routeEta,
  toTrack,
  type Fix,
  type Progress,
  type Track,
} from './guidance';
import type { RoutePlan } from './route';
import { readCache, writeCache } from './training-cache';

const CACHE_KEY = 'active_route';

interface SavedRoute {
  key: string;
  plan: RoutePlan;
  from: LatLng;
}

/** Forget the saved route, which holds the customer's location, once the job is over. */
export function clearSavedRoute(): void {
  writeCache(CACHE_KEY, null);
}

/** A position every second or so for guidance. Never sent anywhere: lib/use-rider-location.ts does the sharing. */
function useGuidePosition(enabled: boolean): Fix | null {
  const [fix, setFix] = useState<Fix | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let sub: Location.LocationSubscription | null = null;
    Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 3 },
      ({ coords }) =>
        setFix({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy ?? undefined })
    ).then(
      (s) => {
        if (stopped) s.remove();
        else sub = s;
      },
      () => {} // The slower position of the screen is still there.
    );
    return () => {
      stopped = true;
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
  const lastTry = useRef<{ key: string; at: number }>({ key: '', at: 0 });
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
    readCache<SavedRoute | null>(CACHE_KEY).then((c) => {
      const old = c?.data;
      if (!live || old?.key !== routeKey) return;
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
    const t = setInterval(() => setTick((n) => n + 1), REROUTE_EVERY_MS / 2);
    return () => clearInterval(t);
  }, []);

  const needsRoute = !track || (progress?.track === track && progress.offCount >= OFF_ROUTE_FIXES);
  useEffect(() => {
    if (!routeKey || !rider || !needsRoute) return;
    const now = Date.now();
    if (lastTry.current.key === routeKey && now - lastTry.current.at < REROUTE_EVERY_MS) return;
    const mine = { key: routeKey, at: now };
    lastTry.current = mine;
    const from = { lat: rider.lat, lng: rider.lng };
    fetchRef.current(from).then(
      (plan) => {
        if (lastTry.current !== mine) return;
        const next = { key: routeKey, plan, from };
        const nextTrack = toTrack(plan);
        // A guess never replaces a road line the rider can see.
        if (!nextTrack && track) {
          setFailedKey(routeKey);
          return;
        }
        setFailedKey(null);
        setSaved({ ...next, track: nextTrack });
        writeCache(CACHE_KEY, next satisfies SavedRoute);
      },
      () => {
        if (lastTry.current === mine) setFailedKey(routeKey);
      }
    );
  }, [routeKey, rider, needsRoute, track, tick]);

  return {
    rider,
    track,
    progress: progress?.track === track ? progress : null,
    destination: route?.plan.destination ?? to,
    eta: routeKey ? routeEta(route?.plan ?? null, route?.from ?? null, progress?.track === track ? progress : null, rider, to) : null,
    /** The last request did not bring a road route. */
    failed: !!routeKey && failedKey === routeKey,
    guiding: guiding && !!track,
    setGuiding,
  };
}
