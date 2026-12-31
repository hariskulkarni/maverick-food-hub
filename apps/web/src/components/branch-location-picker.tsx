'use client';
/**
 * Branch location picker — vanilla Leaflet (the project intentionally avoids
 * react-leaflet so we own the lifecycle directly).
 *
 *  - Draggable saffron 🏠 pin, matching the rider-fleet branch-pin styling.
 *  - Place search box above the map (components/map/search-box.tsx), which also
 *    holds the "Use my location" button → geolocation API → flies the pin.
 *  - Click the map OR drag the pin → reverse-geocode + fire onChange.
 *  - Lat/lng chip overlay at bottom-right; Plus Code, copy and share below the map.
 *
 * `onChange` fires on EVERY change: drag-end, search-pick, geolocate, map click.
 * Parents who need address fields should read `line1/city/state/postalCode`
 * from the payload (only populated when reverse-geocoding succeeds).
 */

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Loader2 } from 'lucide-react';
import { drawAccuracy, PinTools } from '@/components/address-picker';
import { addBasemap } from '@/components/map/basemap';
import { SearchBox } from '@/components/map/search-box';
import { accuracyNote } from '@/lib/geo/pin';

export interface BranchLocationChange {
  lat: number;
  lng: number;
  line1?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}

interface Props {
  initial?: { lat: number; lng: number; address?: string };
  onChange: (v: BranchLocationChange) => void;
  height?: string;
}

// Saffron 🏠 branch pin (matches the rider map's branch-pin treatment).
// Built lazily inside the map-init effect — NOT at module scope — because
// L.divIcon() touches `window`, which would crash server-side rendering when
// this client component is evaluated on the server (e.g. the Settings page).
function makeBranchIcon() {
  return L.divIcon({
    html: `
      <div style="display:grid;place-items:center;width:38px;height:38px;border-radius:50%;background:#f97316;color:white;font-size:18px;box-shadow:0 6px 14px rgba(249,115,22,.45);border:2px solid white;cursor:grab">🏠</div>
    `,
    className: '',
    iconSize: [38, 38],
    iconAnchor: [19, 19]
  });
}

const DEFAULT_CENTER = { lat: 16.3067, lng: 80.4365 }; // Guntur

export function BranchLocationPicker({ initial, onChange, height = '360px' }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    initial && Number.isFinite(initial.lat) && Number.isFinite(initial.lng)
      ? { lat: initial.lat, lng: initial.lng }
      : null
  );
  const [busy, setBusy] = useState(false);
  const circleRef = useRef<L.Circle | null>(null);
  /** What to know about "Use my location": it failed, or it is not exact. */
  const [geoNote, setGeoNote] = useState<string | null>(null);

  // ------------------- Map init -------------------
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const start = coords ?? DEFAULT_CENTER;
    const map = L.map(containerRef.current, {
      center: [start.lat, start.lng],
      zoom: coords ? 16 : 12,
      scrollWheelZoom: true
    });
    mapRef.current = map;
    addBasemap(map);

    const m = L.marker([start.lat, start.lng], { icon: makeBranchIcon(), draggable: true }).addTo(map);
    markerRef.current = m;
    if (!coords) m.setOpacity(0.6); // ghosted until the user actually picks a spot

    m.on('dragend', () => {
      const ll = m.getLatLng();
      m.setOpacity(1);
      handleMove(ll.lat, ll.lng, true);
    });
    map.on('click', (e: L.LeafletMouseEvent) => {
      m.setLatLng(e.latlng);
      m.setOpacity(1);
      handleMove(e.latlng.lat, e.latlng.lng, true);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the pin in sync if `initial` later becomes available (rare, e.g. parent
  // hydrates async). Only run when we still don't have coords locally.
  useEffect(() => {
    if (!initial || coords) return;
    if (!Number.isFinite(initial.lat) || !Number.isFinite(initial.lng)) return;
    flyTo(initial.lat, initial.lng);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial?.lat, initial?.lng]);

  function flyTo(lat: number, lng: number, zoom = 16) {
    const map = mapRef.current;
    const m = markerRef.current;
    if (!map || !m) return;
    m.setLatLng([lat, lng]);
    m.setOpacity(1);
    map.flyTo([lat, lng], zoom, { duration: 0.6 });
  }

  // ------------------- onChange path -------------------
  async function handleMove(lat: number, lng: number, doReverse: boolean) {
    setCoords({ lat, lng });
    circleRef.current?.remove();
    circleRef.current = null;
    setGeoNote(null);
    if (!doReverse) {
      onChangeRef.current({ lat, lng });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/addresses/reverse?lat=${lat}&lng=${lng}`);
      if (res.ok) {
        const j = (await res.json()) as { line1?: string; city?: string; state?: string; postalCode?: string };
        onChangeRef.current({ lat, lng, line1: j.line1, city: j.city, state: j.state, postalCode: j.postalCode });
      } else {
        onChangeRef.current({ lat, lng });
      }
    } catch {
      onChangeRef.current({ lat, lng });
    } finally {
      setBusy(false);
    }
  }

  // ------------------- Geolocation -------------------
  function useMyLocation() {
    const failed = 'We could not find your location. Allow location for this site, or search or tap the map.';
    if (!('geolocation' in navigator)) return setGeoNote(failed);
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        void handleMove(latitude, longitude, true);
        setGeoNote(accuracyNote(accuracy));
        markerRef.current?.setLatLng([latitude, longitude]).setOpacity(1);
        if (mapRef.current) circleRef.current = drawAccuracy(mapRef.current, { lat: latitude, lng: longitude }, accuracy);
      },
      () => { setGeoNote(failed); setBusy(false); },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  return (
    <div className="space-y-2">
      <SearchBox
        label="Find your branch"
        onPick={(p) => { flyTo(p.lat, p.lng); void handleMove(p.lat, p.lng, true); }}
        near={() => coords ?? undefined}
        onUseMyLocation={useMyLocation}
        locating={busy}
      />
      <div className="relative overflow-hidden rounded-xl border" style={{ height }}>
        <div ref={containerRef} className="z-0 h-full w-full" />

        {/* Coords chip — bottom-right, above the map credits */}
        <div className="absolute bottom-10 right-3 z-[400] inline-flex items-center gap-1.5 rounded-full bg-white/95 backdrop-blur px-3 py-1 text-[11px] font-medium shadow">
          {busy && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
          {coords
            ? <span>{coords.lat.toFixed(6)}, {coords.lng.toFixed(6)}</span>
            : <span className="text-muted-foreground">Click on the map to drop a pin</span>}
        </div>
      </div>
      <div role="status">{geoNote && <p className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">{geoNote}</p>}</div>
      {coords && <PinTools key={`${coords.lat},${coords.lng}`} pin={coords} />}
    </div>
  );
}
