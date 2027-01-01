'use client';
/**
 * MapControls — floating control cluster (top-right) for a vanilla Leaflet map.
 *
 * The parent owns the L.Map instance and passes it in via a ref. We render
 * absolute-positioned pill buttons over the map container; the parent's map
 * <div> must be `position: relative` for these to land correctly.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Link2, Plus, Minus, LocateFixed, Maximize2, Shrink } from 'lucide-react';
import { toast } from 'sonner';
import { viewHash } from '@/lib/geo/map-math';

export interface MapControlsProps {
  mapRef: React.RefObject<L.Map | null>;
  /** Shows everything on the map. */
  onFit?: () => void;
  /** Override the recenter zoom level (default 15). */
  recenterZoom?: number;
  /** More buttons (PillButton) under the others. */
  children?: React.ReactNode;
}

export function PillButton({
  onClick,
  title,
  pressed,
  children
}: {
  onClick: () => void;
  title: string;
  /** For a button that switches something on and off. */
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      className="grid size-11 place-items-center rounded-full bg-white text-gray-700 shadow-md ring-1 ring-black/5 transition hover:bg-gray-50 active:scale-95 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
    >
      {children}
    </button>
  );
}

export function MapControls({ mapRef, onFit, recenterZoom = 15, children }: MapControlsProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const meRef = useRef<L.CircleMarker | null>(null);

  // iPhones have no full screen for page parts.
  const canFullscreen = document.fullscreenEnabled;

  const zoomIn = useCallback(() => mapRef.current?.zoomIn(), [mapRef]);
  const zoomOut = useCallback(() => mapRef.current?.zoomOut(), [mapRef]);

  const recenter = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!navigator.geolocation) return void toast.error('This device cannot share its location.');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (mapRef.current !== map) return; // the screen closed while we waited
        const at: L.LatLngTuple = [pos.coords.latitude, pos.coords.longitude];
        meRef.current?.remove();
        meRef.current = L.circleMarker(at, { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1, interactive: false }).addTo(map);
        map.flyTo(at, recenterZoom, { duration: 0.8 });
      },
      () => toast.error('We could not get your location. Check that this site may use it.'),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 }
    );
  }, [mapRef, recenterZoom]);

  async function copyView() {
    const map = mapRef.current;
    if (!map) return;
    const url = window.location.pathname + window.location.search + viewHash(map.getZoom(), map.getCenter());
    try {
      await navigator.clipboard.writeText(window.location.origin + url);
      toast.success('Link to this map view copied');
    } catch {
      window.history.replaceState(null, '', url);
      toast.message('Copy the link from the address bar.');
    }
  }

  const toggleFullscreen = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    // The wrapper, so that these buttons and the panels stay visible too.
    const container = map.getContainer().parentElement ?? map.getContainer();
    if (!document.fullscreenElement) {
      void container.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  }, [mapRef]);

  // Track fullscreen state + force Leaflet to recompute its size on transitions.
  useEffect(() => {
    function onChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
      // Leaflet caches the container size; invalidateSize repaints tiles.
      requestAnimationFrame(() => mapRef.current?.invalidateSize());
    }
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [mapRef]);

  return (
    <div className="pointer-events-none absolute right-3 top-3 z-[400] flex flex-col items-end gap-2">
      <div className="pointer-events-auto flex flex-col gap-1.5">
        <PillButton onClick={zoomIn} title="Zoom in">
          <Plus className="size-4" />
        </PillButton>
        <PillButton onClick={zoomOut} title="Zoom out">
          <Minus className="size-4" />
        </PillButton>
        <PillButton onClick={recenter} title="My location">
          <LocateFixed className="size-4" />
        </PillButton>
        {onFit && (
          <PillButton onClick={onFit} title="Show everything">
            <span className="text-[10px] font-bold leading-none">FIT</span>
          </PillButton>
        )}
        <PillButton onClick={() => void copyView()} title="Copy link to this view">
          <Link2 className="size-4" />
        </PillButton>
        {canFullscreen && (
          <PillButton onClick={toggleFullscreen} title={isFullscreen ? 'Exit full screen' : 'Full screen'}>
            {isFullscreen ? <Shrink className="size-4" /> : <Maximize2 className="size-4" />}
          </PillButton>
        )}
        {children}
      </div>
    </div>
  );
}
