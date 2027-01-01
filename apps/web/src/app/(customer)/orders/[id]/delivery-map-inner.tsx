'use client';
/**
 * The customer's delivery map: restaurant, home, the rider and the road still ahead of them.
 * It shows this order only, and never where the rider has been.
 * Vanilla Leaflet (no react-leaflet): avoids React 18/19 peer-dep mismatch and Next 15 ESM resolution flakiness.
 */

import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { toast } from 'sonner';
import { addBasemap } from '@/components/map/basemap';
import { glideMarker } from '@/components/map/glide-marker';
import { remainingLine } from '@/lib/geo/map-math';
import type { LatLng } from '@/lib/geo/place';
import { decodePolyline } from '@/lib/geo/route';
import { haversineKm } from '@/lib/utils';

interface Props {
  branch: LatLng | null;
  delivery: LatLng | null;
  rider: LatLng | null;
  /** Encoded road line to the door. Absent for an estimate, and then no line is drawn. */
  polyline?: string;
}

function makeIcon(emoji: string, color: string) {
  return L.divIcon({
    html: `<div style="font-size:22px;line-height:1;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:${color};box-shadow:0 2px 6px rgba(0,0,0,.25);border:2px solid white">${emoji}</div>`,
    className: '',
    iconSize: [36, 36],
    iconAnchor: [18, 18]
  });
}

export default function DeliveryMapInner({ branch, delivery, rider, polyline }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const riderMarkerRef = useRef<L.Marker | null>(null);
  const fittedRef = useRef(false);
  // One-shot per-order arrival toast. Stored in a ref so the toast doesn't
  // re-fire on every state change after the rider crosses 200m.
  const arrivalFiredRef = useRef<boolean>(false);

  // Initialise map once on mount
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const center = rider ?? delivery ?? branch ?? { lat: 12.97, lng: 77.64 };

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 13,
      scrollWheelZoom: false
    });
    mapRef.current = map;

    addBasemap(map);

    if (branch) L.marker([branch.lat, branch.lng], { icon: makeIcon('🍽️', '#f23e5c'), title: 'Restaurant' }).bindPopup('Restaurant kitchen').addTo(map);
    if (delivery) L.marker([delivery.lat, delivery.lng], { icon: makeIcon('🏠', '#3a73c1'), title: 'Your address' }).bindPopup('Delivery to you').addTo(map);

    // Fit bounds to known points
    const pts = [branch, delivery].filter(Boolean) as LatLng[];
    if (pts.length >= 2) {
      map.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lng] as [number, number])), { padding: [40, 40], maxZoom: 16 });
    }

    return () => {
      map.remove();
      mapRef.current = null;
      riderMarkerRef.current = null;
      fittedRef.current = false;
    };
    // We intentionally only init once; subsequent changes are reconciled in the
    // useEffects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The rider glides between fixes instead of jumping. The first fix brings rider and home into view.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !rider) return;
    if (riderMarkerRef.current) glideMarker(riderMarkerRef.current, rider);
    else riderMarkerRef.current = L.marker([rider.lat, rider.lng], { icon: makeIcon('🛵', '#16a34a'), title: 'Your rider', zIndexOffset: 500 }).bindPopup('Your rider').addTo(map);
    if (delivery && !fittedRef.current) {
      fittedRef.current = true;
      map.fitBounds(L.latLngBounds([[rider.lat, rider.lng], [delivery.lat, delivery.lng]]), { padding: [40, 40], maxZoom: 16 });
    }
    if (delivery && !arrivalFiredRef.current && haversineKm(rider, delivery) <= 0.2) {
      arrivalFiredRef.current = true;
      toast.info('Rider arriving — please head out');
    }
  }, [rider, delivery]);

  // The road still ahead
  const line = useMemo(() => (polyline ? decodePolyline(polyline) : null), [polyline]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !line) return;
    // No live position: the whole way is still better than an empty map.
    const ahead = rider ? remainingLine(line, rider).line : line;
    const layer = L.layerGroup([
      L.polyline(ahead, { color: '#fff', weight: 8, opacity: 0.9, interactive: false }),
      L.polyline(ahead, { color: '#2563eb', weight: 5, interactive: false }),
    ]).addTo(map);
    return () => { layer.remove(); };
  }, [line, rider]);

  return (
    <div className="relative h-72 w-full overflow-hidden md:rounded-xl md:border">
      <div ref={containerRef} className="z-0 h-full w-full" />
      {!rider && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-white/95 to-transparent p-3 text-center text-xs text-muted-foreground">
          Waiting for rider's GPS… map updates the moment they go online.
        </div>
      )}
    </div>
  );
}
