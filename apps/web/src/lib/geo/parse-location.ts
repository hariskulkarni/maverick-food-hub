/**
 * The one parser for a location that somebody pasted: coordinates, a Google or
 * Apple Maps link, a geo: link, a plus code, or a postal address out of a chat.
 * Pure: no network. server/geo/resolve-location.ts does what needs one.
 * Import it from server code only: Safari before 16.4 cannot load the lookbehind patterns.
 */
import { inIndia, MAX_PASTE_LENGTH, type LatLng } from './place';
import { decodePlusCode } from './plus-code';

export type ParsedLocation =
  | { kind: 'point'; lat: number; lng: number; label?: string; approximate: boolean; swapped: boolean }
  | { kind: 'short_link'; url: string }
  | { kind: 'plus_code'; code: string; town: string }
  | { kind: 'address'; text: string; near?: LatLng }
  | { kind: 'unreadable_link' }
  | { kind: 'empty' };

function point(a: number, b: number, extra: { label?: string; approximate?: boolean } = {}): ParsedLocation | null {
  const valid = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const base = { approximate: extra.approximate ?? false, ...(extra.label ? { label: extra.label } : {}) };
  if (!(valid(a, b) && inIndia({ lat: a, lng: b })) && inIndia({ lat: b, lng: a })) {
    return { kind: 'point', lat: b, lng: a, ...base, swapped: true };
  }
  return valid(a, b) ? { kind: 'point', lat: a, lng: b, ...base, swapped: false } : null;
}

// ─── Coordinates ─────────────────────────────────────────────────────────────

const NUM = String.raw`([+-]?\d{1,3}(?:\.\d+)?)`;
const PAIR_ONLY = new RegExp(String.raw`^\s*(?:loc:)?\s*\(?\s*${NUM}\s*[,;\s]\s*${NUM}\s*\)?\s*(?:\(([^)]*)\))?\s*$`);
// Inside other text a pair needs three decimals each, so door numbers and prices are not read as a place.
const PAIR_IN_TEXT = /(?<![\d.])([+-]?\d{1,3}\.\d{3,})\s*°?\s*([NS])?\s*[,;\s]\s*(?:and\s+)?(?:(?:lng|long|lon|longitude)\s*[:=]?\s*)?([+-]?\d{1,3}\.\d{3,})\s*°?\s*([EW])?(?![\d.])/i;
const DEGREES = String.raw`(\d{1,3})(?:\s*°\s*|\s+)(\d{1,2}(?:\.\d+)?)(?:\s*'\s*|\s+|(?=[NSEW,;]|$))(?:(\d{1,2}(?:\.\d+)?)\s*"?\s*)?`;
const DMS_TRAILING = new RegExp(String.raw`(?<![\d.])${DEGREES}([NS])[\s,;]*${DEGREES}([EW])`, 'i');
const DMS_LEADING = new RegExp(String.raw`\b([NS])\s*${DEGREES}[\s,;]*([EW])\s*${DEGREES}`, 'i');
const DEG_HEMI = /(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*°\s*([NS])[\s,;]*(\d{1,3}(?:\.\d+)?)\s*°\s*([EW])/i;

const straightQuotes = (s: string) => s.replace(/[′’‘ʹ´`]/g, "'").replace(/[″”“ʺ]|''/g, '"').replace(/º|˚/g, '°');

/** Coordinates only; `whole` means the text must be nothing but the pair. */
function parseCoordinates(raw: string, whole: boolean): ParsedLocation | null {
  const text = straightQuotes(raw);
  const only = PAIR_ONLY.exec(text);
  if (only && (only[1]!.includes('.') || only[2]!.includes('.'))) {
    return point(Number(only[1]), Number(only[2]), { label: only[3]?.trim() });
  }
  const dms = (d?: string, m?: string, s?: string, hemi?: string) =>
    Number(m) >= 60 || Number(s ?? 0) >= 60
      ? NaN
      : (Number(d) + Number(m) / 60 + Number(s ?? 0) / 3600) * (/[SW]/i.test(hemi ?? '') ? -1 : 1);
  const t = DMS_TRAILING.exec(text);
  if (t) return point(dms(t[1], t[2], t[3], t[4]), dms(t[5], t[6], t[7], t[8]));
  const l = DMS_LEADING.exec(text);
  if (l) return point(dms(l[2], l[3], l[4], l[1]), dms(l[6], l[7], l[8], l[5]));
  const h = DEG_HEMI.exec(text);
  if (h) return point(dms(h[1], '0', '0', h[2]), dms(h[3], '0', '0', h[4]));
  if (whole) return null;
  const p = PAIR_IN_TEXT.exec(text);
  if (!p) return null;
  const signed = (n: string, hemi?: string) => (/[SW]/i.test(hemi ?? '') ? -Math.abs(Number(n)) : Number(n));
  return point(signed(p[1]!, p[2]), signed(p[3]!, p[4]));
}

// ─── Links ───────────────────────────────────────────────────────────────────

const GOOGLE_HOST = /^(?:(?:www|maps)\.)?google\.(?:com|co\.in|[a-z]{2}|com?\.[a-z]{2})$/;
const APPLE_HOST = 'maps.apple.com';
/** Hosts whose links only redirect to the real map link. */
export const SHORT_LINK_HOSTS: ReadonlySet<string> = new Set(['maps.app.goo.gl', 'goo.gl', 'maps.apple']);

export function isShortMapLink(u: URL): boolean {
  return SHORT_LINK_HOSTS.has(u.hostname) && (u.hostname !== 'goo.gl' || u.pathname.startsWith('/maps'));
}

/** A full Google or Apple Maps link, the only thing a short link may lead to. */
export function isFullMapLink(u: URL): boolean {
  if (u.hostname === APPLE_HOST) return true;
  return GOOGLE_HOST.test(u.hostname) && (u.hostname.startsWith('maps.') || u.pathname.startsWith('/maps'));
}

const LINK = /(?:https?:\/\/|(?<![\w.@/])(?=(?:maps\.app\.goo\.gl|goo\.gl\/maps|maps\.apple(?:\.com)?\/|maps\.google\.|(?:www\.)?google\.[a-z.]{2,6}\/maps|plus\.codes\/)))[^\s<>"]+/gi;

function toUrl(s: string): URL | null {
  try {
    return new URL(/^https?:/i.test(s) ? s.replace(/^http:/i, 'https:') : `https://${s}`);
  } catch {
    return null;
  }
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' ')).trim();
  } catch {
    return s;
  }
}

/** A link parameter or path part: a place if it holds one, else text to search for. */
function linkText(value: string, near?: LatLng): ParsedLocation {
  return parseCoordinates(value, true) ?? plusCode(value) ?? address(value, near);
}

const latLng = (s: string | null): LatLng | undefined => {
  const p = s ? parseCoordinates(s, true) : null;
  return p?.kind === 'point' ? { lat: p.lat, lng: p.lng } : undefined;
};

function parseGoogleLink(u: URL): ParsedLocation {
  const href = decode(u.href.replace(/\+/g, '%2B'));
  const q = u.searchParams;
  const parts = u.pathname.split('/').map(decode);
  const mode = parts[2];

  // Directions keep their stops as !1d(lng)!2d(lat); the last one is where they lead.
  if (mode === 'dir') {
    const stop = [...href.matchAll(/!1d(-?\d+(?:\.\d+)?)!2d(-?\d+(?:\.\d+)?)/g)].pop();
    const p = stop && point(Number(stop[2]), Number(stop[1]));
    if (p) return p;
  }
  const pin = [...href.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)].pop();
  const name = mode === 'place' || mode === 'search' ? parts[3] : undefined;
  if (pin) {
    const p = point(Number(pin[1]), Number(pin[2]), { label: name && !parseCoordinates(name, true) ? name : undefined });
    if (p) return p;
  }

  const texts = [q.get('q'), q.get('query'), q.get('destination'), q.get('daddr')];
  for (const v of [...texts, q.get('ll'), q.get('cbll')]) {
    const p = v ? parseCoordinates(v, true) : null;
    if (p) return p;
  }

  const at = /\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(href);
  const centre = at ? point(Number(at[1]), Number(at[2]), { approximate: true }) : null;
  const near = centre?.kind === 'point' ? { lat: centre.lat, lng: centre.lng } : latLng(q.get('sll'));
  const stops = mode === 'dir' ? parts.slice(3).filter((s) => s && !/^(@|data=|am=)/.test(s)) : [];
  // A one-stop directions path is only the starting point.
  const text = name || texts.find((v) => v?.trim()) || (stops.length > 1 ? stops[stops.length - 1] : undefined);
  if (text && !/^(@|data=)/.test(text)) return linkText(text, near);
  const mapCentre = q.get('center') ? parseCoordinates(q.get('center')!, true) : null;
  if (mapCentre?.kind === 'point') return { ...mapCentre, approximate: true };
  return centre ?? { kind: 'unreadable_link' };
}

function parseAppleLink(u: URL): ParsedLocation {
  const q = u.searchParams;
  const label = q.get('name') ?? q.get('q') ?? q.get('address') ?? undefined;
  for (const key of ['coordinate', 'll', 'daddr', 'destination', 'q']) {
    const p = q.get(key) ? parseCoordinates(q.get(key)!, true) : null;
    if (p?.kind === 'point') return label && !parseCoordinates(label, true) ? { ...p, label } : p;
  }
  const text = q.get('address') || q.get('daddr') || q.get('destination') || q.get('q') || q.get('name');
  return text ? linkText(text, latLng(q.get('sll'))) : { kind: 'unreadable_link' };
}

/** null when the link is not one we know how to read. */
function parseLink(raw: string): ParsedLocation | null {
  const u = toUrl(raw.replace(/[)\].,;:!?'*_]+$/, ''));
  if (!u) return null;
  if (isShortMapLink(u)) return { kind: 'short_link', url: u.href };
  if (isFullMapLink(u)) return u.hostname === APPLE_HOST ? parseAppleLink(u) : parseGoogleLink(u);
  if (u.hostname === 'plus.codes') return plusCode(decode(u.pathname.slice(1).replace(/\+/g, '%2B')));
  // Other map sites (OpenStreetMap, Waze and so on): only plain coordinates count.
  const q = u.searchParams;
  const pair = q.get('mlat') && q.get('mlon') ? `${q.get('mlat')},${q.get('mlon')}` : q.get('ll') ?? q.get('q');
  return pair ? parseCoordinates(pair, true) : null;
}

function parseGeoUri(text: string): ParsedLocation | null {
  const m = /(?:^|\s)(?:geo:([^?\s]*)(?:\?(.*))?|google\.navigation:(.*))$/i.exec(text);
  if (!m) return null;
  const params = new URLSearchParams(m[2] ?? m[3] ?? '');
  const centre = latLng((m[1] ?? '').split(';')[0]!);
  const base = centre && (centre.lat || centre.lng) ? centre : undefined;
  const q = params.get('q')?.trim();
  if (q) return linkText(q, base);
  return base ? point(base.lat, base.lng) : null;
}

// ─── Plus codes ──────────────────────────────────────────────────────────────

const PLUS_CODE = /(?<![A-Z0-9+])([2-9CFGHJMPQRVWX]{4}|[2-9CFGHJMPQRVWX]{6}|[2-9C][2-9CFGHJMPQRV][2-9CFGHJMPQRVWX]{6})\+([2-9CFGHJMPQRVWX]{2,3})(?![A-Z0-9+])/i;

function plusCode(text: string): ParsedLocation | null {
  const m = PLUS_CODE.exec(text);
  if (!m) return null;
  const code = `${m[1]}+${m[2]}`.toUpperCase();
  if (m[1]!.length === 8) {
    const p = decodePlusCode(code);
    return point(p.lat, p.lng);
  }
  return { kind: 'plus_code', code, town: cleanAddress(text.replace(m[0], ' ')) };
}

// ─── Address text ────────────────────────────────────────────────────────────

const ADDRESS_LABEL = /^(?:(?:delivery|shipping|drop|pick\s?-?up|full|my|customer|new)\s+)?(?:address|location|addr|add)(?:\s+is)?\s*[:\-–]+\s*|^(?:deliver|ship|send)(?:\s+it)?\s+to\s*[:\-–]*\s*|^(?:drop|pick\s?-?up)\s*(?:at)?\s*[:\-–]+\s*|^to\s*:\s*/i;
const PERSON_LABELS = String.raw`(?:customer\s+|contact\s+|receiver(?:'s)?\s+|recipient(?:'s)?\s+)?(?:name|person|phone|mobile|mob|ph|tel|cell|contact|whats\s?app|e-?mail|number|no)(?:\s*(?:no|number))?\.?`;
const PERSON_PART = new RegExp(String.raw`^(?:${PERSON_LABELS}|attn|attention|recipient|receiver|customer|order(?:\s*(?:id|no|number))?|order\s*#\w*)\s*[:=\-–].*$|^[csdwh]\/o\b.*$|^(?:mr|mrs|ms|smt)\.?\s+[\p{L}. ]+$`, 'iu');
// "Name: A Phone: B Address: C" on one line: every known label starts a new part.
const INLINE_LABEL = new RegExp(String.raw`\s+(?=(?:${PERSON_LABELS}|(?:delivery\s+|shipping\s+)?address|deliver to|landmark)\s*:)`, 'gi');
const PHONE = /(?<![\d.])(?:\+?91[\s-]?|0)?[6-9](?:\d{9}|\d{4}[\s-]\d{5}|\d{2}[\s-]\d{3}[\s-]\d{4}|\d{3}[\s-]\d{3}[\s-]\d{3})(?![\d.])|(?<!\d)(?:\+91[\s-]?|0)\d{2,4}[\s-]?\d{3,4}[\s-]?\d{4}(?!\d)|\+\d[\d\s-]{8,14}\d/g;
const EMAIL = /\S+@\S+\.\S+/g;

/**
 * Address text that may go to an outside search service: no phone number, email
 * or "Name:" part. A name without a label in front of it cannot be told apart
 * from a building name, so it stays.
 */
export function cleanAddress(raw: string): string {
  return raw
    .replace(LINK, ' ')
    .replace(EMAIL, ' ')
    .replace(PHONE, ' ')
    .replace(/[*_~|\u200b-\u200f\u202a-\u202e]+/g, ' ')
    .replace(INLINE_LABEL, '\n')
    .split(/[\n\r,;]+/)
    .map((part) => part.trim().replace(ADDRESS_LABEL, '').trim())
    .filter((part) => /[\p{L}\d]/u.test(part) && !PERSON_PART.test(part))
    .map((part) => part.replace(/\b(?:phone|mobile|mob|ph|call(?: me)?(?: on| at)?|whats\s?app|contact)\.?\s*[:\-]?\s*$/i, '').replace(/[-–\s.:]+$/, '').replace(/\b([1-9]\d{2})\s(\d{3})$/, '$1$2').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(', ');
}

function address(raw: string, near?: LatLng): ParsedLocation {
  const text = cleanAddress(raw);
  return text ? { kind: 'address', text, ...(near ? { near } : {}) } : { kind: 'empty' };
}

export function parseLocation(raw: string): ParsedLocation {
  const text = (raw ?? '').slice(0, MAX_PASTE_LENGTH).replace(/\u00a0/g, ' ').trim();
  if (!text) return { kind: 'empty' };

  const geo = parseGeoUri(text);
  if (geo) return geo;

  const links = text.match(LINK) ?? [];
  for (const link of links) {
    const found = parseLink(link);
    if (found && found.kind !== 'empty' && found.kind !== 'unreadable_link') return found;
  }

  const rest = links.length ? text.replace(LINK, ' ').trim() : text;
  const found = parseCoordinates(rest, false) ?? plusCode(rest);
  if (found) return found;
  // Words sent along with a link we cannot read ("I am here") are not an address.
  if (links.length && !/\d|,/.test(rest)) return { kind: 'unreadable_link' };
  return address(rest);
}
