/** Photon (OpenStreetMap data) address search inside India. Forgives spelling. Server-only. */
import { geocoderJson } from '@/server/geocoding';
import type { LatLng, Place } from '@/lib/geo/place';

const INDIA_CENTROID = { lat: 20.5937, lng: 78.9629 };
const INDIA_BBOX = '68,6,97.5,37.5';

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    housenumber?: string;
    street?: string;
    district?: string;
    city?: string;
    state?: string;
    postcode?: string;
    country?: string;
    countrycode?: string;
  };
}

/** Throws when Photon cannot answer; [] means it found nothing. */
export async function autocomplete(query: string, near: LatLng = INDIA_CENTROID): Promise<Place[]> {
  const base = (process.env.PHOTON_URL || 'https://photon.komoot.io').replace(/\/+$/, '');
  const params = new URLSearchParams({
    q: query,
    limit: '5',
    lang: 'en',
    lat: String(near.lat),
    lon: String(near.lng),
    bbox: INDIA_BBOX
  });
  const data = await geocoderJson<{ features?: PhotonFeature[] }>('photon', `${base}/api/?${params}`);
  const out: Place[] = [];
  for (const f of data.features ?? []) {
    const c = f.geometry?.coordinates;
    const p = f.properties ?? {};
    // The box also covers parts of the neighbouring countries.
    if (!c || c.length < 2 || (p.countrycode && p.countrycode !== 'IN')) continue;
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const label = [p.name, street, p.district, p.city, p.state, p.country]
      .filter((v, i, a): v is string => !!v && a.indexOf(v) === i)
      .join(', ');
    if (!label) continue;
    out.push({ label, lat: c[1], lng: c[0], ...(p.postcode ? { pincode: p.postcode } : {}) });
  }
  return out;
}
