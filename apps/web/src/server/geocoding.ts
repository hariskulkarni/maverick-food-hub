/**
 * Nominatim (OpenStreetMap) lookups, and the queue every free geocoder goes through.
 *
 * The usage policy allows 1 request a second, no type-ahead search, and asks for
 * an identifying User-Agent and caching. Each provider has its own queue, one
 * call a second; every call has a time limit, so one that hangs cannot hold up
 * the rest. Call these from the server only.
 */
import { brand } from '@/lib/brand';
import type { LatLng, Place } from '@/lib/geo/place';

interface ReverseResult {
  line1: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

const nominatimUrl = () => (process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org').replace(/\/+$/, '');
const UA = `${brand.name}/1.0 (+${brand.url})`;
const MIN_GAP_MS = 1000;
const TIMEOUT_MS = 4000;
const MAX_WAITING = 8;

interface Lane { tail: Promise<unknown>; lastAt: number; waiting: number }
const lanes: Record<'nominatim' | 'photon', Lane> = {
  nominatim: { tail: Promise.resolve(), lastAt: 0, waiting: 0 },
  photon: { tail: Promise.resolve(), lastAt: 0, waiting: 0 }
};

/** GET JSON from a geocoder in its turn. Throws when it is busy, slow, down or refuses. */
export async function geocoderJson<T>(provider: keyof typeof lanes, url: string): Promise<T> {
  const lane = lanes[provider];
  if (lane.waiting >= MAX_WAITING) throw new Error(`${provider}: too many searches waiting`);
  lane.waiting += 1;
  const run = lane.tail.then(async () => {
    const wait = lane.lastAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lane.lastAt = Date.now();
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!res.ok) throw new Error(`${provider}: HTTP ${res.status}`);
    return (await res.json()) as T;
  });
  // Keep the queue moving when a call fails.
  lane.tail = run.catch(() => undefined).then(() => { lane.waiting -= 1; });
  return run;
}

interface NominatimAddress {
  house_number?: string;
  road?: string;
  pedestrian?: string;
  neighbourhood?: string;
  suburb?: string;
  village?: string;
  town?: string;
  city?: string;
  state_district?: string;
  state?: string;
  postcode?: string;
  country?: string;
  country_code?: string;
}

function pickCity(a: NominatimAddress): string {
  return a.city || a.town || a.village || a.suburb || a.neighbourhood || '';
}

function pickLine1(a: NominatimAddress, fallback: string): string {
  const street = [a.house_number, a.road || a.pedestrian].filter(Boolean).join(' ').trim();
  if (street) return street;
  // If Nominatim couldn't parse a street, fall back to the leading chunk of the display name.
  return fallback.split(',').slice(0, 2).join(',').trim();
}

/** Address search inside India. Throws when Nominatim cannot answer; [] means it found nothing. */
export async function searchAddresses(query: string, near?: LatLng): Promise<Place[]> {
  const params = new URLSearchParams({ format: 'json', addressdetails: '1', countrycodes: 'in', limit: '5', 'accept-language': 'en', q: query });
  if (near) params.set('viewbox', [near.lng - 0.5, near.lat + 0.5, near.lng + 0.5, near.lat - 0.5].join(','));
  const rows = await geocoderJson<{ lat: string; lon: string; display_name: string; address?: NominatimAddress }[]>(
    'nominatim',
    `${nominatimUrl()}/search?${params}`
  );
  return rows.map((r) => ({
    lat: parseFloat(r.lat),
    lng: parseFloat(r.lon),
    label: r.display_name,
    ...(r.address?.postcode ? { pincode: r.address.postcode } : {})
  }));
}

export async function reverseGeocode(lat: number, lng: number): Promise<ReverseResult> {
  const url =
    `${nominatimUrl()}/reverse?format=json&addressdetails=1` +
    `&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}`;
  try {
    const data = await geocoderJson<{ display_name?: string; address?: NominatimAddress }>('nominatim', url);
    const a = data.address ?? {};
    return {
      line1: pickLine1(a, data.display_name ?? ''),
      city: pickCity(a),
      state: a.state || a.state_district || '',
      postalCode: a.postcode || '',
      country: (a.country_code || 'in').toUpperCase()
    };
  } catch {
    // The pin still counts; the person types the address.
    return { line1: '', city: '', state: '', postalCode: '', country: 'IN' };
  }
}
