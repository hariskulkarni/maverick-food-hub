import type L from 'leaflet';
import type { LatLng } from '@/lib/geo/place';

const running = new WeakMap<L.Marker, number>();

/** Moves a marker to its new place smoothly. A newer move takes over from one still running. */
export function glideMarker(marker: L.Marker, to: LatLng, ms = 900) {
  cancelAnimationFrame(running.get(marker) ?? 0);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    marker.setLatLng(to);
    return;
  }
  const from = marker.getLatLng();
  const t0 = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - t0) / ms));
    const e = 1 - (1 - t) ** 3;
    marker.setLatLng([from.lat + (to.lat - from.lat) * e, from.lng + (to.lng - from.lng) * e]);
    if (t < 1) running.set(marker, requestAnimationFrame(step));
  };
  running.set(marker, requestAnimationFrame(step));
}
