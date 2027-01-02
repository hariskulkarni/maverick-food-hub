/** Photon (OpenStreetMap data) address search inside India. Forgives spelling. Server-only. */
import { geocoderJson } from '@/server/geocoding';
import { inIndia, type LatLng, type Place } from '@/lib/geo/place';
import { ownJson } from './own-json';

/** Guntur, where our restaurants are. Used when the caller has no place to prefer; towns elsewhere are still found by name. */
const HOME = { lat: 16.3067, lng: 80.4365 };
const PUBLIC_PHOTON = 'https://photon.komoot.io';
const OWN_TIMEOUT_MS = 2000;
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
type PhotonAnswer = { features?: PhotonFeature[] };

/** Our own Photon server, or null. The public one does not allow search while typing, so it never counts, even when PHOTON_URL names it. */
export function ownPhotonUrl(): string | null {
  const url = process.env.PHOTON_URL?.replace(/\/+$/, '');
  return url && !/^https?:\/\/([^/]*\.)?komoot\.io(?=[:/]|$)/i.test(url) ? url : null;
}

function searchParams(query: string, near: LatLng) {
  return new URLSearchParams({ q: query, limit: '5', lang: 'en', lat: String(near.lat), lon: String(near.lng), bbox: INDIA_BBOX });
}

/** Throws when Photon cannot answer; [] means it found nothing. */
export async function autocomplete(query: string, near: LatLng = HOME): Promise<Place[]> {
  if (ownPhotonUrl()) return suggest(query, near);
  return readPlaces(await geocoderJson<PhotonAnswer>('photon', `${PUBLIC_PHOTON}/api/?${searchParams(query, near)}`));
}

/** Search on our own server: no queue, so it can follow somebody's typing. Throws without one. */
export async function suggest(query: string, near: LatLng = HOME): Promise<Place[]> {
  return askOwn(`api?${searchParams(query, near)}`);
}

/** What people give directions by. OpenStreetMap keys. */
const LANDMARKS = ['amenity', 'shop', 'tourism', 'leisure', 'railway', 'historic', 'healthcare', 'office'];

/** Named places within 300 m, nearest first. Our own server only. */
export async function nearbyLandmarks(at: LatLng): Promise<Place[]> {
  const params = new URLSearchParams({ lat: String(at.lat), lon: String(at.lng), radius: '0.3', limit: '15', lang: 'en' });
  for (const key of LANDMARKS) params.append('osm_tag', key);
  return (await askOwn(`reverse?${params}`, true)).slice(0, 5);
}

async function askOwn(path: string, namedOnly = false): Promise<Place[]> {
  const base = ownPhotonUrl();
  if (!base) throw new Error('photon: no server of our own');
  return readPlaces((await ownJson(`${base}/${path}`, undefined, OWN_TIMEOUT_MS)) as PhotonAnswer, namedOnly);
}

function readPlaces(data: PhotonAnswer, namedOnly = false): Place[] {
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
    const at = { lat: c[1], lng: c[0] };
    if (!label || (namedOnly && (!p.name || out.some((o) => o.label === label))) || !inIndia(at)) continue;
    out.push({ label, ...at, ...(p.postcode ? { pincode: p.postcode } : {}) });
  }
  return out;
}
