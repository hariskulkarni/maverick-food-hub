'use client';
import { useEffect, useRef, useState } from 'react';
import { fetchLeg, type Leg } from '@/lib/geo/fetch-leg';
import { remainingLine } from '@/lib/geo/map-math';
import type { FleetRider, LatLng } from '@/lib/live-fleet';

export interface RiderRoute { next: Leg; onward: Leg | null }

const OFF_ROUTE_M = 100;

/**
 * Road route of a rider: to the next stop, then on to the customer when that stop is the restaurant.
 * Asked again every `refreshMs`, or within 10 s once the rider has left the line.
 */
export function useRiderRoute(rider: FleetRider | null, drop: LatLng | null, refreshMs: number): RiderRoute | null {
  const refresh = useRef(refreshMs);
  refresh.current = refreshMs;
  const [route, setRoute] = useState<{ key: string; value: RiderRoute } | null>(null);
  const at = useRef<LatLng | null>(rider);
  at.current = rider;
  const next = rider?.dest ?? null;
  const onwardTo = rider?.status === 'ACCEPTED' ? drop : null;
  const key = rider && next ? [rider.riderId, next.lat, next.lng, onwardTo?.lat, onwardTo?.lng].join() : '';

  useEffect(() => {
    if (!key || !next) return;
    let stopped = false;
    let busy = false;
    let askedAt = 0;
    let line: LatLng[] | null = null;
    let onward: Leg | null = null;
    const tick = async () => {
      const from = at.current;
      if (!from || busy || document.hidden) return;
      const offRoute = line !== null && remainingLine(line, from).offM > OFF_ROUTE_M;
      if (!offRoute && Date.now() - askedAt < refresh.current) return;
      busy = true;
      askedAt = Date.now();
      const [leg, after] = await Promise.all([fetchLeg(from, next), onward?.estimate === false || !onwardTo ? onward : fetchLeg(next, onwardTo)]);
      busy = false;
      if (stopped) return;
      line = leg.line;
      onward = after;
      setRoute({ key, value: { next: leg, onward: after } });
    };
    void tick();
    const t = setInterval(tick, 10_000);
    return () => { stopped = true; clearInterval(t); };
    // `key` stands for every point used here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return route && route.key === key ? route.value : null;
}
