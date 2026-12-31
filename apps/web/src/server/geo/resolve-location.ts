/** Pasted text to a place on the map. Used by every search box, web and rider app. */
import { searchAddresses } from '@/server/geocoding';
import { autocomplete } from '@/server/geo/autocomplete';
import { isFullMapLink, isShortMapLink, parseLocation, type ParsedLocation } from '@/lib/geo/parse-location';
import { recoverPlusCode } from '@/lib/geo/plus-code';
import { inIndia, MAX_ADDRESS_LENGTH, type LatLng, type Place, type ResolveResult } from '@/lib/geo/place';

/**
 * The one place that picks the address search services, first choice first.
 * Both use OpenStreetMap data, which matches the web maps. Google's results may
 * only be shown on a Google map, so a Google search could only be added for the
 * Android rider app, and it needs billing approved first.
 */
const PROVIDERS: ((query: string, near?: LatLng) => Promise<Place[]>)[] = [autocomplete, searchAddresses];

const SEARCH_BUDGET_MS = 12_000;
const CACHE_TTL_MS = 60 * 60_000;
const CACHE_MAX = 500;
const cache = new Map<string, { at: number; places: Place[] }>();

const MSG = {
  approximate: 'This is the closest match, not the exact spot. Check the pin before you use it.',
  mapCentre: 'That link shows a map, not a marked place, so this is only the middle of that map. Check the pin before you use it.',
  swapped: 'The two numbers were the wrong way round, so we swapped them. Check the pin.',
  outside: 'This place is outside India.',
  notFound: 'We could not find that place. Try the area, town and PIN code, or paste a map link.',
  unreadable: 'We could not read a place from that link. Open it in your maps app, copy the address or the coordinates, and paste those.',
  needsTown: 'A short plus code needs its town after it, for example XHPF+3R Bengaluru.',
  nearestCode: 'That short code has no town, so this is the match closest to the map you are looking at. Check the pin.',
  empty: 'Type or paste an address, a map link or coordinates.',
  tooLong: 'That text is too long. Paste only the address or the link.',
  unavailable: 'Address search is not working right now. Try again in a minute, or paste a map link or coordinates.'
};

const notFound = (message: string): ResolveResult => ({ status: 'not_found', places: [], approximate: false, message });
const unavailable: ResolveResult = { status: 'unavailable', places: [], approximate: false, message: MSG.unavailable };

function foundPoint(p: Extract<ParsedLocation, { kind: 'point' }>): ResolveResult {
  const label = p.label?.trim() || `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
  const message = p.swapped ? MSG.swapped : p.approximate ? MSG.mapCentre : inIndia(p) ? null : MSG.outside;
  return { status: 'found', places: [{ lat: p.lat, lng: p.lng, label }], approximate: p.approximate, message };
}

// ─── Short links ─────────────────────────────────────────────────────────────

const MAX_HOPS = 3;
const HOP_TIMEOUT_MS = 3000;

/**
 * Where a short map link leads. Only the listed short-link hosts are ever
 * contacted, over https, and only their Location header is read; the full map
 * link they end at is returned without being opened.
 */
export async function expandShortLink(start: string): Promise<{ url: string } | 'refused' | 'unavailable'> {
  let next = start;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    let u: URL;
    try {
      u = new URL(next);
    } catch {
      return 'refused';
    }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return 'refused';
    if (isFullMapLink(u)) return { url: u.href };
    if (!isShortMapLink(u) || hop === MAX_HOPS) return 'refused';
    try {
      const res = await fetch(u.href, { redirect: 'manual', signal: AbortSignal.timeout(HOP_TIMEOUT_MS) });
      await res.body?.cancel();
      if (res.status >= 500 || res.status === 429) return 'unavailable';
      const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!location) return 'refused';
      next = new URL(location, u).href;
    } catch {
      return 'unavailable';
    }
  }
  return 'refused';
}

// ─── Address search ──────────────────────────────────────────────────────────

const PIN = /(?<!\d)[1-9]\d{5}(?!\d)/;
const STATE = /^(?:india|bharat|andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|orissa|punjab|rajasthan|sikkim|tamil ?nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|jammu and kashmir|ladakh)$/i;
const DOOR = /^(?:(?:flat|door|house|h|d|plot|shop|unit|room|apartment|apt|villa|site)\s*\.?\s*(?:number|no|#)?\s*\.?\s*[:#-]?\s*[a-z]?-?\d[\w/-]*|#\s*[\w/-]+|\d+[a-z]?(?:[/-]\w+)*(?=$))\s*/i;
const FLOOR = /\b(?:\d+(?:st|nd|rd|th)|ground|first|second|third|top)\s+floor\b/gi;
const LANDMARK = /\b(?:near(?:by)?|opp(?:osite)?|behind|beside|next to|adjacent to|in front of|above|below|landmark)\b.*$/i;

/** The whole address first, then simpler versions that a map is more likely to know. */
export function addressAttempts(text: string): string[] {
  const pin = PIN.exec(text)?.[0];
  const parts = text
    .split(',')
    .map((s) => s.replace(PIN, '').replace(LANDMARK, '').replace(FLOOR, '').trim().replace(DOOR, '').replace(/^[\s.-]+|[\s.-]+$/g, ''))
    .filter(Boolean);
  const local = parts.filter((s) => !STATE.test(s));
  const join = (list: string[]) => [...list, ...(pin ? [pin] : [])].join(', ');
  return [...new Set([text, join(parts), join(local.slice(-2)), pin ?? ''])].filter(Boolean);
}

const RENAMED: Record<string, string> = {
  bangalore: 'bengaluru', bombay: 'mumbai', madras: 'chennai', calcutta: 'kolkata', gurgaon: 'gurugram', mysore: 'mysuru', vizag: 'visakhapatnam'
};
const words = (s: string) =>
  (s.toLowerCase().match(/[\p{L}\p{M}\d]+/gu) ?? []).filter((w) => w !== 'india').map((w) => RENAMED[w] ?? w);

/** Share of the searched words that the result really has. -1 when its PIN is from another region. */
function coverage(query: string, place: Place): number {
  const pin = PIN.exec(query)?.[0];
  if (pin && place.pincode && pin.slice(0, 2) !== place.pincode.slice(0, 2)) return -1;
  const have = new Set(words(`${place.label} ${place.pincode ?? ''}`));
  const want = words(query).filter((w) => w !== pin || place.pincode);
  return want.length ? want.filter((w) => have.has(w)).length / want.length : 0;
}

async function searchOnce(provider: number, query: string, near?: LatLng): Promise<Place[]> {
  const key = `${provider}|${query.toLowerCase()}|${near ? `${near.lat.toFixed(1)},${near.lng.toFixed(1)}` : ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.places;
  const places = await PROVIDERS[provider]!(query, near);
  cache.delete(key);
  cache.set(key, { at: Date.now(), places });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return places;
}

/** For tests. */
export const clearLocationCache = () => cache.clear();

/** Accept a result that has at least this share of the searched words. Below it (a typo, half a word) it is only a guess. */
const GOOD_MATCH = 0.6;

async function searchText(text: string, near?: LatLng): Promise<ResolveResult> {
  const stopAt = Date.now() + SEARCH_BUDGET_MS;
  const down = new Set<number>();
  let guesses: Place[] = [];
  const attempts = addressAttempts(text);
  for (const [i, query] of attempts.entries()) {
    for (let p = 0; p < PROVIDERS.length; p++) {
      if (down.has(p)) continue;
      if (Date.now() > stopAt) return guesses.length ? asFound(guesses, true) : unavailable;
      let places: Place[];
      try {
        places = await searchOnce(p, query, near);
      } catch {
        down.add(p);
        continue;
      }
      const scored = places.map((place) => ({ place, score: coverage(query, place) })).filter((x) => x.score >= 0);
      const good = scored.filter((x) => x.score >= GOOD_MATCH).sort((a, b) => b.score - a.score);
      const areaOnly = /^\d{6}$/.test(query);
      if (good.length) return asFound(good.map((x) => x.place), i > 0 || areaOnly || good[0]!.score < 1);
      if (!guesses.length) guesses = scored.map((x) => x.place);
    }
  }
  if (guesses.length) return asFound(guesses, true);
  // With a service down, "not found" would be a claim we cannot make.
  return down.size ? unavailable : notFound(MSG.notFound);
}

function asFound(places: Place[], approximate: boolean): ResolveResult {
  return { status: 'found', places, approximate, message: approximate ? MSG.approximate : null };
}

export async function resolveLocation(raw: string, near?: LatLng): Promise<ResolveResult> {
  let parsed = parseLocation(raw);
  if (parsed.kind === 'short_link') {
    const target = await expandShortLink(parsed.url);
    if (target === 'unavailable') return unavailable;
    parsed = target === 'refused' ? { kind: 'unreadable_link' } : parseLocation(target.url);
  }
  switch (parsed.kind) {
    case 'point':
      return foundPoint(parsed);
    case 'plus_code': {
      let ref = near;
      if (parsed.town) {
        const town = await searchText(parsed.town.slice(0, MAX_ADDRESS_LENGTH), near);
        if (town.status !== 'found') return town;
        ref = town.places[0];
      }
      if (!ref) return notFound(MSG.needsTown);
      const p = recoverPlusCode(parsed.code, ref);
      const label = [parsed.code, parsed.town].filter(Boolean).join(' ');
      const found = foundPoint({ kind: 'point', ...p, label, approximate: !parsed.town, swapped: false });
      return parsed.town ? found : { ...found, message: MSG.nearestCode };
    }
    case 'address': {
      if (parsed.text.length > MAX_ADDRESS_LENGTH) return notFound(MSG.tooLong);
      const result = await searchText(parsed.text, parsed.near ?? near);
      if (result.status === 'found' || !parsed.near) return result;
      return foundPoint({ kind: 'point', ...parsed.near, label: parsed.text, approximate: true, swapped: false });
    }
    case 'empty':
      return notFound(MSG.empty);
    default:
      return notFound(MSG.unreadable);
  }
}
