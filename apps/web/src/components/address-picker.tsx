'use client';
/**
 * Reusable address picker — Leaflet map (vanilla, no react-leaflet) + a search
 * box, "Use my location" button, and editable address fields. A searched place
 * only moves the pin: the location counts once the customer confirms, taps the
 * map or drags the pin.
 *
 * Owner: customer profile (`/profile/addresses`). Other surfaces reuse it, so
 * keep the API simple: `initial` + `onChange`, with `near` and `landmark` optional.
 */

import { useEffect, useId, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Copy, MapPinCheck, Share2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { addBasemap } from '@/components/map/basemap';
import { SearchBox } from '@/components/map/search-box';
import { accuracyNote, areaNote, encodePlusCode, type Area } from '@/lib/geo/pin';
import { googleMapsUrl, type LatLng, type Place } from '@/lib/geo/place';
import { haversineKm } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';

export interface PickedAddress {
  label: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  /** Only there when the picker was given `landmark`. */
  landmark?: string;
}

interface Props {
  initial?: Partial<PickedAddress>;
  onChange: (addr: PickedAddress) => void;
  /** Where the map opens and what the search prefers until there is a pin, such as the restaurant branch. */
  near?: LatLng;
  /** Adds a landmark field with places near the pin to tap. For screens without a landmark field of their own. */
  landmark?: boolean;
  /** For screens that ask for the label themselves. */
  hideLabel?: boolean;
}

const LANDMARK_MAX = 120;
/** "Shankar Vilas" out of "Shankar Vilas, Brodipet, Guntur, India". */
const placeName = (p: Place) => p.label.split(',')[0]!.trim().slice(0, LANDMARK_MAX);
/** A tapped landmark is dropped once the pin is this far from it. */
const LANDMARK_KM = 0.5;

// Guntur as a sensible default — most of the platform's launch users.
const DEFAULT_CENTER = { lat: 16.3067, lng: 80.4365 };

function pinIcon() {
  return L.divIcon({
    html:
      '<div style="font-size:22px;line-height:1;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:#f23e5c;box-shadow:0 2px 6px rgba(0,0,0,.25);border:2px solid white">📍</div>',
    className: '',
    iconSize: [36, 36],
    iconAnchor: [18, 32]
  });
}

/** How sure the device is of a position. Clicks go through it to the map. */
export function drawAccuracy(map: L.Map, at: LatLng, metres: number): L.Circle {
  map.flyToBounds(L.latLng(at.lat, at.lng).toBounds(metres * 2), { maxZoom: 16, duration: 0.8 });
  return L.circle([at.lat, at.lng], { radius: metres, color: '#2563eb', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
}

/** The pin's Plus Code, with ways to copy or send the spot. Give it a `key` per pin, so an old message goes away. */
export function PinTools({ pin }: { pin: LatLng }) {
  const [note, setNote] = useState('');
  const code = encodePlusCode(pin);

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNote(done);
    } catch {
      setNote(`Copy this yourself: ${text}`);
    }
  }

  async function share() {
    const url = googleMapsUrl(pin);
    if (navigator.share) {
      try {
        return await navigator.share({ title: 'Location', text: `Plus Code ${code}`, url });
      } catch (e) {
        if ((e as Error).name === 'AbortError') return; // closed the share sheet
      }
    }
    await copy(url, 'Map link copied. Paste it to share.');
  }

  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11" aria-label={`Copy Plus Code ${code}`} onClick={() => void copy(code, 'Plus Code copied.')}>
          <Copy aria-hidden className="size-4" /> <span className="font-mono">{code}</span>
        </Button>
        <Button type="button" variant="outline" className="h-11" onClick={() => void copy(`${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}`, 'Location copied.')}>
          <Copy aria-hidden className="size-4" /> Copy location
        </Button>
        <Button type="button" variant="outline" className="h-11" onClick={() => void share()}>
          <Share2 aria-hidden className="size-4" /> Share
        </Button>
      </div>
      <p role="status" className="select-text break-all text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

export function AddressPicker({ initial, onChange, near, landmark = false, hideLabel = false }: Props) {
  const id = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  const circleRef = useRef<L.Circle | null>(null);

  const startLat = initial?.latitude ?? near?.lat ?? DEFAULT_CENTER.lat;
  const startLng = initial?.longitude ?? near?.lng ?? DEFAULT_CENTER.lng;

  const [form, setForm] = useState<PickedAddress>({
    label: initial?.label || 'Home',
    line1: initial?.line1 || '',
    line2: initial?.line2 || '',
    city: initial?.city || '',
    state: initial?.state || '',
    postalCode: initial?.postalCode || '',
    country: initial?.country || 'IN',
    latitude: initial?.latitude ?? null,
    longitude: initial?.longitude ?? null,
    ...(landmark ? { landmark: initial?.landmark || '' } : {})
  });
  const { latitude: pinLat, longitude: pinLng } = form;
  const pin = pinLat != null && pinLng != null ? { lat: pinLat, lng: pinLng } : null;

  /** A searched place whose pin the customer has not confirmed yet. */
  const [unconfirmed, setUnconfirmed] = useState<Place | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  /** What to know about "Use my location": it failed, or it is not exact. */
  const [geoNote, setGeoNote] = useState<string | null>(null);
  /** The area the lookup gave for the pin, and the one the person typed: the lookup overwrites the fields. */
  const [pinArea, setPinArea] = useState<Area | null>(null);
  const [typed, setTyped] = useState<Area>({ postalCode: form.postalCode, city: form.city });
  const [nearby, setNearby] = useState<Place[]>([]);
  const tapped = useRef<Place | null>(null);
  /** Counts pin moves, so a slow lookup for an earlier pin is ignored. */
  const moves = useRef(0);

  // Bubble form changes up to the parent.
  useEffect(() => {
    onChange(form);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);

  // Mount the map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [startLat, startLng],
      zoom: initial?.latitude ? 16 : 12,
      scrollWheelZoom: true
    });
    mapRef.current = map;

    addBasemap(map);

    const marker = L.marker([startLat, startLng], { icon: pinIcon(), draggable: true }).addTo(map);
    markerRef.current = marker;

    marker.on('dragend', async () => {
      const { lat, lng } = marker.getLatLng();
      await reverseFill(lat, lng);
    });
    map.on('click', (e: L.LeafletMouseEvent) => {
      marker.setLatLng(e.latlng);
      void reverseFill(e.latlng.lat, e.latlng.lng);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The branch can arrive, or change, after the map is up. Never moves a pin somebody placed.
  useEffect(() => {
    if (!near || pin || unconfirmed) return;
    mapRef.current?.setView([near.lat, near.lng]);
    markerRef.current?.setLatLng([near.lat, near.lng]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near?.lat, near?.lng]);

  // Landmarks around the pin. An extra: without an answer the person types one.
  useEffect(() => {
    setNearby([]);
    if (!landmark || pinLat == null || pinLng == null) return;
    const ctrl = new AbortController();
    fetch('/api/geo/nearby', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: pinLat, lng: pinLng }),
      signal: ctrl.signal
    })
      .then(async (res) => {
        const data = res.ok ? ((await res.json()) as { places: Place[] }) : null;
        if (data && !ctrl.signal.aborted) setNearby(data.places);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [landmark, pinLat, pinLng]);

  // A saved address that only lacks its pin keeps the text the customer typed (door number, floor).
  const keepText = !!initial?.line1 && initial.latitude == null;

  /** Forgets what was said about the pin before this one. */
  function startMove(): number {
    circleRef.current?.remove();
    circleRef.current = null;
    setUnconfirmed(null);
    setGeoNote(null);
    setPinArea(null);
    return ++moves.current;
  }

  async function reverseFill(lat: number, lng: number, searched?: Place) {
    const move = startMove();
    // The pin counts even when the address lookup is slow or fails.
    const dropLandmark = tapped.current && haversineKm(tapped.current, { lat, lng }) > LANDMARK_KM;
    if (dropLandmark) tapped.current = null;
    setForm((f) => ({ ...f, latitude: lat, longitude: lng, ...(dropLandmark ? { landmark: '' } : {}) }));
    setReverseLoading(true);
    try {
      const res = await fetch('/api/customer/addresses/reverse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat, lng })
      });
      const found = res.ok
        ? ((await res.json()) as { line1: string; city: string; state: string; postalCode: string; country: string })
        : null;
      if (move !== moves.current) return;
      setPinArea({ postalCode: found?.postalCode || searched?.pincode || '', city: found?.city || '' });
      const data = keepText ? null : found;
      setForm((f) => ({
        ...f,
        // Guests get no address lookup, so the name of the searched place stands in.
        line1: data?.line1 || f.line1 || searched?.label.slice(0, 120) || '',
        city: data?.city || f.city,
        state: data?.state || f.state,
        postalCode: data?.postalCode || (!keepText && searched?.pincode) || f.postalCode,
        country: data?.country || f.country
      }));
    } catch {
      // Offline or lookup down: the customer types the address.
    } finally {
      if (move === moves.current) setReverseLoading(false);
    }
  }

  function flyToAndPin(lat: number, lng: number) {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    map.flyTo([lat, lng], 16, { duration: 0.8 });
    marker.setLatLng([lat, lng]);
  }

  function showSearched(place: Place) {
    startMove();
    setReverseLoading(false);
    flyToAndPin(place.lat, place.lng);
    // Drop the earlier pin, or saving now would use a spot that is no longer on the map.
    setForm((f) => ({ ...f, latitude: null, longitude: null }));
    setUnconfirmed(place);
  }

  function useMyLocation() {
    const failed = 'We could not find your location. Allow location for this site, or search or tap the map.';
    if (typeof navigator === 'undefined' || !navigator.geolocation) return setGeoNote(failed);
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const filled = reverseFill(latitude, longitude);
        setGeoNote(accuracyNote(accuracy));
        markerRef.current?.setLatLng([latitude, longitude]);
        if (mapRef.current) circleRef.current = drawAccuracy(mapRef.current, { lat: latitude, lng: longitude }, accuracy);
        await filled;
        setGeoLoading(false);
      },
      () => { setGeoNote(failed); setGeoLoading(false); },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  const areaWarning = pinArea && areaNote(pinArea, typed);

  return (
    <div className="space-y-3">
      <SearchBox
        onPick={showSearched}
        near={() => pin ?? near}
        onUseMyLocation={useMyLocation}
        locating={geoLoading}
      />

      {/* Map */}
      <div className="relative overflow-hidden rounded-xl border" style={{ height: 320 }}>
        <div ref={containerRef} className="z-0 h-full w-full" />
        {reverseLoading && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-white/95 to-transparent p-2 text-center text-xs text-muted-foreground">
            Looking up address…
          </div>
        )}
      </div>

      {unconfirmed && (
        <Button type="button" className="h-11 w-full" onClick={() => void reverseFill(unconfirmed.lat, unconfirmed.lng, unconfirmed)}>
          <MapPinCheck aria-hidden className="size-4" /> Yes, the pin is in the right place
        </Button>
      )}
      <p role="status" className="text-sm text-muted-foreground">
        {unconfirmed
          ? 'Is the pin at your door? Confirm it, or tap the map or drag the pin to move it.'
          : !pin
          ? 'Tap the map where you want your delivery, or search or use your location.'
          : 'Location set. Tap the map or drag the pin to correct it.'}
      </p>
      <div role="status">
        {(geoNote || areaWarning) && <p className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">{[geoNote, areaWarning].filter(Boolean).join(' ')}</p>}
      </div>
      {pin && <PinTools key={`${pin.lat},${pin.lng}`} pin={pin} />}

      {/* Editable fields */}
      <Card className="card-lift">
        <CardContent className="space-y-3 p-4">
          <div className={hideLabel ? undefined : 'grid grid-cols-2 gap-3'}>
            {!hideLabel && (
              <div>
                <Label htmlFor={`${id}-label`}>Label</Label>
                <Select value={form.label} onValueChange={(v) => setForm((f) => ({ ...f, label: v }))}>
                  <SelectTrigger id={`${id}-label`} className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Home">Home</SelectItem>
                    <SelectItem value="Work">Work</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            <div>
              <Label htmlFor={`${id}-pin`}>PIN code</Label>
              <Input
                id={`${id}-pin`}
                maxLength={12}
                className="mt-1"
                value={form.postalCode}
                onChange={(e) => {
                  setForm((f) => ({ ...f, postalCode: e.target.value }));
                  setTyped((t) => ({ ...t, postalCode: e.target.value }));
                }}
              />
            </div>
          </div>
          <div>
            <Label htmlFor={`${id}-line1`}>Address line 1</Label>
            <Input
              id={`${id}-line1`}
              maxLength={200}
              className="mt-1"
              value={form.line1}
              onChange={(e) => setForm((f) => ({ ...f, line1: e.target.value }))}
              placeholder="House number, street"
            />
          </div>
          <div>
            <Label htmlFor={`${id}-line2`}>Address line 2</Label>
            <Input
              id={`${id}-line2`}
              maxLength={200}
              className="mt-1"
              value={form.line2}
              onChange={(e) => setForm((f) => ({ ...f, line2: e.target.value }))}
              placeholder={landmark ? 'Apartment, floor (optional)' : 'Apartment, landmark (optional)'}
            />
          </div>
          {landmark && (
            <div>
              <Label htmlFor={`${id}-landmark`}>Landmark</Label>
              <Input
                id={`${id}-landmark`}
                className="mt-1 h-11"
                maxLength={LANDMARK_MAX}
                value={form.landmark ?? ''}
                onChange={(e) => { tapped.current = null; setForm((f) => ({ ...f, landmark: e.target.value })); }}
                placeholder="Near or opposite… (optional)"
              />
              {nearby.length > 0 && (
                <div role="group" aria-label="Places near the pin" className="mt-2 flex flex-wrap items-center gap-2">
                  <span aria-hidden className="text-xs text-muted-foreground">Near</span>
                  {nearby.map((p) => {
                    const name = placeName(p);
                    return (
                      <Button
                        key={`${p.lat},${p.lng},${p.label}`}
                        type="button"
                        variant={form.landmark === name ? 'secondary' : 'outline'}
                        aria-pressed={form.landmark === name}
                        className="h-auto min-h-11 max-w-full whitespace-normal break-words text-left"
                        onClick={() => { tapped.current = p; setForm((f) => ({ ...f, landmark: name })); }}
                      >
                        {name}
                      </Button>
                    );
                  })}
                </div>
              )}
              <p role="status" className="sr-only">
                {nearby.length > 0 && `${nearby.length} ${nearby.length === 1 ? 'place' : 'places'} near the pin to choose as the landmark.`}
              </p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`${id}-city`}>City</Label>
              <Input
                id={`${id}-city`}
                maxLength={60}
                className="mt-1"
                value={form.city}
                onChange={(e) => {
                  setForm((f) => ({ ...f, city: e.target.value }));
                  setTyped((t) => ({ ...t, city: e.target.value }));
                }}
              />
            </div>
            <div>
              <Label htmlFor={`${id}-state`}>State</Label>
              <Input
                id={`${id}-state`}
                maxLength={60}
                className="mt-1"
                value={form.state}
                onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default AddressPicker;
