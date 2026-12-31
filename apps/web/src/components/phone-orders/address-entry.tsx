'use client';
import dynamic from 'next/dynamic';
import type { PickedAddress } from '@/components/address-picker';
import type { PhoneOrderAddress } from '@/lib/phone-order';

// The only place phone orders touch the map, so a better map search needs one change here.
// Leaflet uses `window` at import time, so it never renders on the server.
const AddressPicker = dynamic(() => import('@/components/address-picker').then((m) => m.AddressPicker), {
  ssr: false,
  loading: () => <div className="grid h-80 w-full place-items-center rounded-xl border bg-muted/40 text-sm text-muted-foreground">Loading map…</div>,
});

/** Complete once there is a street line and a pin; null until then. */
export function toPhoneAddress(a: PickedAddress): PhoneOrderAddress | null {
  if (a.line1.trim().length < 2 || a.latitude == null || a.longitude == null) return null;
  const text = (s: string) => s.trim() || undefined;
  return {
    line1: a.line1.trim(), line2: text(a.line2), city: text(a.city), state: text(a.state), postalCode: text(a.postalCode), label: text(a.label),
    lat: a.latitude, lng: a.longitude,
  };
}

export const addressText = (a: PhoneOrderAddress) => [a.line1, a.line2, a.city].filter(Boolean).join(', ');

export function AddressEntry({ value, onChange }: { value: PhoneOrderAddress | null; onChange: (a: PhoneOrderAddress | null) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        Search for the area or landmark, then move the pin to the customer. “Use my location” finds this device, not the customer.
      </p>
      <AddressPicker
        initial={value ? { ...value, latitude: value.lat, longitude: value.lng } : undefined}
        onChange={(a) => onChange(toPhoneAddress(a))}
      />
    </div>
  );
}
