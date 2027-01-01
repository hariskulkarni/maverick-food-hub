'use client';
/** Straight-line distance between points the user puts on a Leaflet map. Shown while it is on; the parent leaves map clicks to it. */
import { useEffect, useState } from 'react';
import L from 'leaflet';
import { Button } from '@/components/ui/button';
import { kmText } from '@/lib/geo/map-math';
import { haversineKm } from '@/lib/utils';
import type { LatLng } from '@/lib/geo/place';

export const lengthKm = (points: LatLng[]) => points.slice(1).reduce((sum, p, i) => sum + haversineKm(points[i]!, p), 0);

export function MeasureTool({ mapRef, onClose }: { mapRef: React.RefObject<L.Map | null>; onClose: () => void }) {
  const [points, setPoints] = useState<LatLng[]>([]);
  const add = ({ lat, lng }: LatLng) => setPoints((p) => [...p, { lat, lng }]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onClick = (e: L.LeafletMouseEvent) => add(e.latlng);
    map.on('click', onClick);
    map.getContainer().style.cursor = 'crosshair';
    return () => { map.off('click', onClick); map.getContainer().style.cursor = ''; };
  }, [mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    L.polyline(points, { color: '#ea580c', weight: 3, dashArray: '4 6', interactive: false }).addTo(layer);
    for (const p of points) L.circleMarker(p, { radius: 5, color: '#fff', weight: 2, fillColor: '#ea580c', fillOpacity: 1, interactive: false }).addTo(layer);
    return () => { layer.remove(); };
  }, [mapRef, points]);

  return (
    <div className="absolute inset-x-3 bottom-3 z-[450] mx-auto flex max-w-lg flex-wrap items-center gap-2 rounded-xl border bg-card p-2 text-sm shadow-lg">
      <div className="min-w-0 flex-1" role="status">
        {points.length < 2 ? 'Click two or more points on the map.' : <><b>{kmText(lengthKm(points))}</b> <span className="text-muted-foreground">in a straight line</span></>}
      </div>
      {/* For the keyboard: move the map with the arrow keys, then add its middle. */}
      <Button type="button" variant="outline" className="h-11" onClick={() => { const c = mapRef.current?.getCenter(); if (c) add(c); }}>Add map centre</Button>
      <Button type="button" variant="outline" className="h-11" disabled={!points.length} onClick={() => setPoints((p) => p.slice(0, -1))}>Undo</Button>
      <Button type="button" className="h-11" onClick={onClose}>Done</Button>
    </div>
  );
}
