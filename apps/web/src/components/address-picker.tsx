'use client';
/**
 * Reusable address picker — Leaflet map (vanilla, no react-leaflet) + a search
 * box, "Use my location" button, and editable address fields. A searched place
 * only moves the pin: the location counts once the customer confirms, taps the
 * map or drags the pin.
 *
 * Owner: customer profile (`/profile/addresses`). Other surfaces may reuse it
 * later — keep the API simple: `initial` + `onChange`.
 */

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPinCheck } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { SearchBox } from '@/components/map/search-box';
import type { Place } from '@/lib/geo/place';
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
}

interface Props {
  initial?: Partial<PickedAddress>;
  onChange: (addr: PickedAddress) => void;
}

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

export function AddressPicker({ initial, onChange }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  const startLat = initial?.latitude ?? DEFAULT_CENTER.lat;
  const startLng = initial?.longitude ?? DEFAULT_CENTER.lng;

  const [form, setForm] = useState<PickedAddress>({
    label: initial?.label || 'Home',
    line1: initial?.line1 || '',
    line2: initial?.line2 || '',
    city: initial?.city || '',
    state: initial?.state || '',
    postalCode: initial?.postalCode || '',
    country: initial?.country || 'IN',
    latitude: initial?.latitude ?? null,
    longitude: initial?.longitude ?? null
  });

  /** A searched place whose pin the customer has not confirmed yet. */
  const [unconfirmed, setUnconfirmed] = useState<Place | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);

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

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    }).addTo(map);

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

  // A saved address that only lacks its pin keeps the text the customer typed (door number, floor).
  const keepText = !!initial?.line1 && initial.latitude == null;

  async function reverseFill(lat: number, lng: number, searched?: Place) {
    setUnconfirmed(null);
    // The pin counts even when the address lookup is slow or fails.
    setForm((f) => ({ ...f, latitude: lat, longitude: lng }));
    setReverseLoading(true);
    try {
      const res = await fetch('/api/customer/addresses/reverse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat, lng })
      });
      const data = res.ok && !keepText
        ? ((await res.json()) as { line1: string; city: string; state: string; postalCode: string; country: string })
        : null;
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
      setReverseLoading(false);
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
    flyToAndPin(place.lat, place.lng);
    // Drop the earlier pin, or saving now would use a spot that is no longer on the map.
    setForm((f) => ({ ...f, latitude: null, longitude: null }));
    setUnconfirmed(place);
  }

  function useMyLocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        flyToAndPin(latitude, longitude);
        await reverseFill(latitude, longitude);
        setGeoLoading(false);
      },
      () => setGeoLoading(false),
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  return (
    <div className="space-y-3">
      <SearchBox
        onPick={showSearched}
        near={() => (form.latitude != null && form.longitude != null ? { lat: form.latitude, lng: form.longitude } : undefined)}
        onUseMyLocation={useMyLocation}
        locating={geoLoading}
      />

      {/* Map */}
      <div className="relative overflow-hidden rounded-xl border" style={{ height: 320 }}>
        <div ref={containerRef} className="h-full w-full" />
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
          : form.latitude == null || form.longitude == null
          ? 'Tap the map where you want your delivery, or search or use your location.'
          : 'Location set. Tap the map or drag the pin to correct it.'}
      </p>

      {/* Editable fields */}
      <Card className="card-lift">
        <CardContent className="space-y-3 p-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Label</Label>
              <Select value={form.label} onValueChange={(v) => setForm((f) => ({ ...f, label: v }))}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Home">Home</SelectItem>
                  <SelectItem value="Work">Work</SelectItem>
                  <SelectItem value="Other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>PIN code</Label>
              <Input
                className="mt-1"
                value={form.postalCode}
                onChange={(e) => setForm((f) => ({ ...f, postalCode: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>Address line 1</Label>
            <Input
              className="mt-1"
              value={form.line1}
              onChange={(e) => setForm((f) => ({ ...f, line1: e.target.value }))}
              placeholder="House number, street"
            />
          </div>
          <div>
            <Label>Address line 2</Label>
            <Input
              className="mt-1"
              value={form.line2}
              onChange={(e) => setForm((f) => ({ ...f, line2: e.target.value }))}
              placeholder="Apartment, landmark (optional)"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>City</Label>
              <Input
                className="mt-1"
                value={form.city}
                onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
              />
            </div>
            <div>
              <Label>State</Label>
              <Input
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
