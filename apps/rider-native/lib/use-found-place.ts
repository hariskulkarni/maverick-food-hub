/** The place a rider searched for or marked on a map, and whether they asked for the way there. */
import { useCallback, useState } from 'react';
import { dispatch, type FoundPlace } from './api-dispatch';
import type { LatLng } from './geo';
import { plusCode } from './map-core';

export function useFoundPlace() {
  const [found, setFound] = useState<FoundPlace | null>(null);
  const [routing, setRouting] = useState(false);

  const pick = useCallback((p: FoundPlace | null) => {
    setFound(p);
    setRouting(false);
  }, []);

  /** A point the rider pressed and held: the pin at once, its address when the server knows one. */
  const mark = useCallback(
    ({ lat, lng }: LatLng) => {
      const point: FoundPlace = { lat, lng, label: plusCode({ lat, lng }), marked: true };
      pick(point);
      dispatch.addressAt(point).then(
        ({ label }) => {
          if (label) setFound((now) => (now === point ? { ...point, label } : now));
        },
        () => {} // The plus code names the point well enough.
      );
    },
    [pick]
  );

  return { found, routing, setRouting, pick, mark };
}
