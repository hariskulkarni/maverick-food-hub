/**
 * The steps, the rules and the draft of a new restaurant. No React here: the website's tests run this file and compare
 * it with the website's own rules.
 */

// ── Web addresses ───────────────────────────────────────────────────────────
/** The address of a brand page: small letters and digits, hyphens between words. */
export const brandAddress = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
/** The address of a restaurant (/r/…): never a hyphen. */
export const webAddress = (name: string) => brandAddress(name).replace(/-/g, '');
/** What may be typed as the address of a restaurant. */
export const typedAddress = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 64);
const RESERVED = ['www', 'admin', 'platform', 'kitchen', 'rider', 'api'];
export const addressProblem = (slug: string): string | null =>
  !/^[a-z0-9]{2,64}$/.test(slug) ? 'Use 2 to 64 small letters and digits, without spaces or hyphens.'
    : RESERVED.includes(slug) ? 'This address is reserved for Flavrly. Choose another one.' : null;

// ── Checks of single fields ─────────────────────────────────────────────────
export const MAX_COMMISSION = 50;
export const PASSWORD_MIN = 12;
export const mobileOf = (text: string): string | null => {
  const m = /^(?:0|(?:00)?91)?([6-9]\d{9})$/.exec(text.replace(/\D/g, ''));
  return m ? `+91${m[1]}` : null;
};
export const pinProblem = (v: string) => (/^[1-9]\d{5}$/.test(v.trim()) ? null : 'A PIN code has 6 digits and does not start with 0.');
export const emailProblem = (v: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : 'This email is not complete.');
export const inIndia = (lat: number, lng: number) => lat >= 6 && lat <= 37.5 && lng >= 68 && lng <= 97.5;
/** A typed number within its limits, or null. */
export const numberIn = (text: string, min: number, max: number): number | null => {
  const n = /^\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : NaN;
  return n >= min && n <= max ? n : null;
};
/** Today in India as 2027-01-31. */
export const todayKey = (now = new Date()) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
/** "31/12/2027" or "31-12-27" as 2027-12-31; null when it is not a day. */
export function dayKey(text: string): string | null {
  const m = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2}|\d{4})$/.exec(text.trim());
  if (!m) return null;
  const key = `${m[3]!.length === 2 ? `20${m[3]}` : m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const d = new Date(`${key}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(key) ? key : null;
}
export const dayText = (key: string | null | undefined) => (key ? key.slice(0, 10).split('-').reverse().join('/') : '');

export interface Licence { number: string; /** Typed as 31/12/2027. */ until: string; /** The licence has no end date. */ noEnd: boolean; /** Then: the day it was seen as active. */ checked: string }
export const EMPTY_LICENCE: Licence = { number: '', until: '', noEnd: false, checked: '' };
/** Why a restaurant may not be live with this licence, or null. The same decision as the server's. */
export function licenceProblem(l: Licence, now = new Date()): string | null {
  const n = l.number.replace(/\s+/g, '');
  if (!n) return 'Add the FSSAI number. It has 14 digits and is on the licence.';
  if (!/^\d{14}$/.test(n)) return `An FSSAI number has 14 digits. You typed ${n.length}.`;
  if (!/^[12]/.test(n)) return 'An FSSAI number starts with 1 or 2. Check the number on the licence.';
  const day = dayKey(l.noEnd ? l.checked : l.until);
  if (!day) return l.noEnd ? 'Add the day you saw it as active on FoSCoS, for example 31/12/2026.' : 'Add the end date of the licence, for example 31/12/2027.';
  if (l.noEnd) return day > todayKey(now) ? 'The day of the FoSCoS check cannot be in the future.' : null;
  return day < todayKey(now) ? 'This licence has expired. Add the renewed one.' : null;
}
export const licenceBody = (l: Licence) => ({ number: l.number.replace(/\s+/g, ''), expiresOn: (!l.noEnd && dayKey(l.until)) || '', checkedOn: (l.noEnd && dayKey(l.checked)) || '' });

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
/** A first password of 12 letters that do not look alike. `random`: base64 from Android, where every letter has the same chance; the last one has not. */
export function passwordFrom(random: string): string | null {
  const fit = [...random.replace(/=+$/, '').slice(0, -1)].filter((ch) => LETTERS.includes(ch));
  return fit.length < PASSWORD_MIN ? null : fit.slice(0, PASSWORD_MIN).join('');
}

// ── The draft ───────────────────────────────────────────────────────────────
export interface Staff { key: string; role: 'ADMIN' | 'KITCHEN'; email: string; name: string }
export interface NewRider { key: string; phone: string; name: string; vehicle: 'BIKE' | 'SCOOTER' | 'BICYCLE'; number: string }
export interface Table { key: string; name: string; seats: string }
export interface Draft {
  step: number;
  name: string; address: string; /** The address was typed, so the name no longer changes it. */ ownAddress: boolean;
  cuisine: string; commission: string; tagline: string; description: string; logo: string; cover: string; email: string; phone: string;
  brand: 'solo' | 'existing' | 'new'; brandId: string | null; brandName: string; brandTagline: string;
  branch: { name: string; line1: string; city: string; state: string; pin: string; lat: number | null; lng: number | null; usualHours: boolean; radius: string; tax: string; baseFee: string; perKm: string; packing: string };
  licence: Licence;
  staff: Staff[]; riders: NewRider[];
  starterMenu: boolean; freebies: boolean;
  dineIn: boolean; deposit: string; discount: string; minutes: string; tables: Table[];
}
export const STEPS = ['Name', 'Brand', 'First branch', 'Team', 'Riders', 'Check'] as const;
export const newDraft = (key: () => string): Draft => ({
  step: 0, name: '', address: '', ownAddress: false, cuisine: '', commission: '15', tagline: '', description: '', logo: '', cover: '', email: '', phone: '',
  brand: 'solo', brandId: null, brandName: '', brandTagline: '',
  branch: { name: 'Main branch', line1: '', city: '', state: '', pin: '', lat: null, lng: null, usualHours: true, radius: '7', tax: '5', baseFee: '40', perKm: '8', packing: '20' },
  licence: EMPTY_LICENCE,
  staff: [{ key: key(), role: 'ADMIN', email: '', name: '' }, { key: key(), role: 'KITCHEN', email: '', name: '' }],
  riders: [], starterMenu: true, freebies: false, dineIn: false, deposit: '200', discount: '10', minutes: '90', tables: [],
});
/** What the phone keeps when the app closes. The draft has no passwords: they are made in memory when it is open. */
export const draftToKeep = (d: Draft): string => JSON.stringify({ v: 1, draft: d });
/** A kept draft, or null when it is from another version or cannot be read. */
export function keptDraft(text: string): Draft | null {
  try {
    const x = JSON.parse(text) as { v?: number; draft?: Draft };
    return x.v === 1 && x.draft && Array.isArray(x.draft.staff) && x.draft.branch && x.draft.licence ? x.draft : null;
  } catch { return null; }
}

const twice = (values: string[]) => { const v = values.filter(Boolean); return new Set(v).size < v.length; };
const LIMITS = { radius: [0.5, 50, 'The delivery distance is 0.5 to 50 km.'], tax: [0, 40, 'The tax is 0 to 40%.'], baseFee: [0, 2000, 'The delivery fee is ₹0 to ₹2000.'], perKm: [0, 200, 'The fee per km is ₹0 to ₹200.'], packing: [0, 1000, 'The packing fee is ₹0 to ₹1000.'] } as const;

/** What is still wrong in one step. Empty: it is complete. */
export function stepProblems(d: Draft, step: number, now = new Date()): string[] {
  const out: (string | null | false)[] = [];
  if (step === 0) {
    out.push(d.name.trim().length < 2 && 'Add the name of the restaurant.', addressProblem(d.address));
    out.push(numberIn(d.commission, 0, MAX_COMMISSION) === null && `The commission is 0 to ${MAX_COMMISSION}%.`);
    out.push(d.email.trim() ? emailProblem(d.email) && 'The contact email is not complete.' : null);
  } else if (step === 1) {
    out.push(d.brand === 'existing' && !d.brandId && 'Choose the brand.', d.brand === 'new' && brandAddress(d.brandName).length < 2 && 'Add the name of the new brand.');
  } else if (step === 2) {
    const b = d.branch;
    out.push(!b.name.trim() && 'Add the name of the branch.', !b.line1.trim() && 'Add the street address.', !b.city.trim() && 'Add the city.', pinProblem(b.pin));
    out.push(b.lat === null || b.lng === null ? 'Put the kitchen on the map.' : !inIndia(b.lat, b.lng) && 'The place on the map is outside India.');
    out.push(licenceProblem(d.licence, now));
    for (const k of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) out.push(numberIn(b[k], LIMITS[k][0], LIMITS[k][1]) === null && LIMITS[k][2]);
  } else if (step === 3) {
    out.push(d.staff.filter((s) => s.role === 'ADMIN').length !== 1 && 'There must be exactly one admin.', !d.staff.some((s) => s.role === 'KITCHEN') && 'Add at least one kitchen login.');
    out.push(d.staff.some((s) => emailProblem(s.email)) && 'Every person needs a complete email.', twice(d.staff.map((s) => s.email.trim().toLowerCase())) && 'Two people have the same email.');
  } else if (step === 4) {
    out.push(d.riders.some((r) => !mobileOf(r.phone)) && 'Every rider needs a 10-digit Indian mobile number.', twice(d.riders.map((r) => mobileOf(r.phone) ?? '')) && 'Two riders have the same phone number.');
  } else if (d.dineIn) {
    out.push(numberIn(d.deposit, 0, 100_000) === null && 'The deposit is ₹0 to ₹100000.', numberIn(d.discount, 0, 100) === null && 'The dine-in discount is 0 to 100%.', numberIn(d.minutes, 15, 600) === null && 'A table is kept for 15 to 600 minutes.');
    out.push(d.tables.some((t) => !t.name.trim() || numberIn(t.seats, 1, 50) === null) && 'Every table needs a name and 1 to 50 seats.');
  }
  return out.filter((x): x is string => !!x);
}
export const allProblems = (d: Draft, now = new Date()) => STEPS.flatMap((_, step) => stepProblems(d, step, now).map((text) => ({ step, text })));

/** What the restaurant will still miss before it can go live. The server checks again after it is made. */
export function goLivePreview(d: Draft): { label: string; ok: boolean; required: boolean }[] {
  return [
    { label: 'Contact phone for customers and riders', ok: !!mobileOf(d.phone), required: true },
    { label: 'Address and place on the map', ok: stepProblems(d, 2).length === 0, required: true },
    { label: 'Valid FSSAI licence', ok: !licenceProblem(d.licence), required: true },
    { label: 'Opening hours', ok: d.branch.usualHours, required: true },
    { label: 'At least one dish', ok: d.starterMenu, required: true },
    { label: 'Logo', ok: !!d.logo, required: false },
  ];
}

const orNull = (s: string) => s.trim() || null;
/** What is sent to make the restaurant. Call it only when `allProblems` is empty. */
export function newRestaurantBody(d: Draft, password: (staffKey: string) => string) {
  const b = d.branch;
  const l = licenceBody(d.licence);
  return {
    identity: {
      name: d.name.trim(), slug: d.address, cuisine: orNull(d.cuisine), tagline: orNull(d.tagline), description: orNull(d.description), logoUrl: d.logo || null, coverImageUrl: d.cover || null,
      contactEmail: orNull(d.email), contactPhone: mobileOf(d.phone) ?? orNull(d.phone), commissionPct: Number(d.commission),
    },
    brand: d.brand === 'existing' ? { mode: 'existing', brandId: d.brandId } : d.brand === 'new' ? { mode: 'new', name: d.brandName.trim(), slug: brandAddress(d.brandName), tagline: orNull(d.brandTagline) } : { mode: 'solo' },
    branch: {
      name: b.name.trim(), line1: b.line1.trim(), city: b.city.trim(), state: orNull(b.state), postalCode: b.pin.trim(), country: 'IN', latitude: b.lat, longitude: b.lng,
      serviceRadiusKm: Number(b.radius), taxRatePct: Number(b.tax), baseDeliveryFee: Number(b.baseFee), perKmDeliveryFee: Number(b.perKm), packagingFee: Number(b.packing),
      fssaiLicenseNumber: l.number, fssaiExpiresOn: l.expiresOn, fssaiCheckedOn: l.checkedOn,
      hours: b.usualHours ? [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, openMin: 660, closeMin: 1380 })) : undefined,
    },
    staff: d.staff.map((s) => ({ role: s.role, email: s.email.trim().toLowerCase(), tempPassword: password(s.key), name: orNull(s.name) })),
    riders: d.riders.map((r) => ({ phone: mobileOf(r.phone), name: orNull(r.name), vehicleType: r.vehicle, vehicleNumber: orNull(r.number) })),
    seedStarterMenu: d.starterMenu, allowFreebies: d.freebies,
    dineIn: { enabled: d.dineIn, deposit: Number(d.deposit) || 0, discountPct: Math.round(Number(d.discount)) || 0, durationMin: Math.round(Number(d.minutes)) || 90, tables: d.dineIn ? d.tables.map((t) => ({ name: t.name.trim(), capacity: Math.round(Number(t.seats)) })) : [] },
  };
}

/** Only what changed, for the server. An empty text clears the field. */
export function changedOnly<T extends Record<string, string>>(before: T, after: T): Partial<Record<keyof T, string | null>> {
  const out: Partial<Record<keyof T, string | null>> = {};
  for (const k of Object.keys(after) as (keyof T)[]) if (after[k]!.trim() !== before[k]!.trim()) out[k] = after[k]!.trim() || null;
  return out;
}
