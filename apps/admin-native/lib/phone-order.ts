/**
 * Phone orders: the order being typed in, and the rules of the website's phone order pages (apps/web: lib/phone-order.ts,
 * components/phone-orders/draft.ts; tests/unit/admin-app-phone.test.ts compares the two). Pure: no React, no native code.
 */
import { clock, day } from './format';
import { exact } from './orders';

/** Tone of lib/theme, written out: importing it would bring React Native's types into the website's type check. */
type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

export const EXPIRY_CHOICES = [10, 20, 30, 60] as const;
/** For orders with a set time only. */
export const SCHEDULED_EXPIRY_MIN = 120;
export const DEFAULT_EXPIRY_MIN = 20;
export const MAX_SENDS = 3;
export const SEND_GAP_MS = 60_000;
export const MAX_PER_DISH = 50;
export const MAX_SCHEDULE_DAYS = 7;

// ── What the server sends ───────────────────────────────────────────────────
export type Stage = 'NOT_SENT' | 'SENT' | 'OPENED' | 'PAYING' | 'PAID' | 'EXPIRED' | 'CANCELLED' | 'NOT_MINE';
export type Channel = 'WHATSAPP' | 'SMS' | 'COPY';
export interface PhoneRow {
  id: string; orderId: string; code: string; branchId: string; phone: string; callerName: string; total: number; itemsSummary: string;
  fulfillmentType: string; scheduledFor: string | null; stage: Stage; orderStatus: string; expiresAt: string; sendCount: number; lastSentAt: string | null;
  /** Empty once the order is paid. */
  link: string;
  message: string; whatsappUrl: string; smsUrl: string; canAutoSend: { sms: boolean; whatsapp: boolean };
  /** The automatic text. ENDED: its page no longer works. null: none was tried. */
  text: 'SENT' | 'FAILED' | 'ENDED' | null;
  takenBy: { name: string; role: 'ADMIN' | 'ADMIN_ASSIST' }; canEdit: boolean; canCancel: boolean; problem: string | null; refund: string | null;
}
export interface SavedAddress { id: string; label: string; line: string; lat: number | null; lng: number | null }
export interface NewAddress { line1: string; line2?: string; landmark?: string; city?: string; state?: string; postalCode?: string; label?: string; lat: number; lng: number }
export interface PastLine {
  menuItemId: string | null; comboId: string | null; variantId: string | null; optionIds: string[]; options: string | null;
  quantity: number; notes: string | null; name: string; unitPrice: number; available: boolean;
}
export interface Caller {
  known: boolean; name: string | null; addresses: SavedAddress[];
  recentOrders: { id: string; code: string; placedAt: string; total: number; items: PastLine[] }[];
  openPhoneOrder: PhoneRow | null;
}
export interface Quote {
  subtotal: number; discount: number; delivery: number; packing: number; tax: number; total: number; minOrderShort: number; gift: string | null;
  serviceable: boolean | null; distanceKm: number | null; etaMin: number | null; problems: string[];
}
export interface Detail {
  phoneOrder: PhoneRow;
  draft: { branchId: string; fulfillmentType: 'PICKUP' | 'DELIVERY'; addressId: string | null; address: SavedAddress | null; lines: PastLine[]; notes: string | null; scheduledFor: string | null; couponCode: string | null };
}
export interface Size { id: string; name: string; price: number; isDefault: boolean; isAvailable: boolean }
export interface AddOn { id: string; name: string; priceDelta: number; isDefault: boolean; isAvailable: boolean }
export interface Group { id: string; name: string; minSelect: number; maxSelect: number; required: boolean; options: AddOn[] }
export interface MenuItem {
  id: string; name: string; price: number; isVeg: boolean; isAvailable: boolean; description?: string | null; spicyLevel?: number;
  /** Why it cannot be added at the time of this order, when it is not sold out. */
  notServed?: string | null;
  variants?: Size[]; modifierGroups?: Group[];
}
export interface Combo { id: string; name: string; price: number; description?: string | null; isAvailable?: boolean }
export interface PhoneMenu {
  branch: { id: string; name: string; open: boolean; pickup: boolean; delivery: boolean; later?: boolean };
  categories: { id: string; name: string; items: MenuItem[] }[];
  combos: Combo[];
}
export interface Place { id: string; name: string; branches: { id: string; name: string; city?: string }[] }

// ── The order being typed in ────────────────────────────────────────────────
export const STEPS = ['caller', 'place', 'items', 'confirm'] as const;
export type Step = (typeof STEPS)[number];
export const STEP_LABEL: Record<Step, string> = { caller: 'Customer', place: 'Pickup or delivery', items: 'Dishes', confirm: 'Read back' };

export interface DraftLine {
  key: string; menuItemId: string | null; comboId: string | null; variantId: string | null; optionIds: string[];
  /** Size and add-ons in words. */
  options: string | null;
  name: string; unitPrice: number; quantity: number; notes: string;
}
export interface Draft {
  step: Step; phone: string; callerName: string; branchId: string; fulfillmentType: 'PICKUP' | 'DELIVERY' | null;
  addressId: string | null; address: NewAddress | null; /** The chosen address in words, to read back. */ addressLine: string;
  lines: DraftLine[]; notes: string; /** Instant, or null for as soon as possible. */ scheduledFor: string | null; couponCode: string | null;
  expiresInMin: number; requestId: string; /** Set while changing an order that already has a link. */ edit: { id: string; code: string } | null;
}
let made = 0;
/** Unique for this account on this phone; the server only needs it to recognise a repeated request. */
export const newId = () => `app-${Date.now().toString(36)}-${(++made).toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
export const emptyDraft = (branchId: string): Draft => ({
  step: 'caller', phone: '', callerName: '', branchId, fulfillmentType: null, addressId: null, address: null, addressLine: '',
  lines: [], notes: '', scheduledFor: null, couponCode: null, expiresInMin: DEFAULT_EXPIRY_MIN, requestId: newId(), edit: null,
});
export const isStarted = (d: Draft) => d.lines.length > 0 || !!d.phone;

/** The ten digits of an Indian mobile number from anything typed or pasted, or null. */
export function mobileDigits(raw: string): string | null {
  let d = raw.replace(/\D/g, '').replace(/^00/, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
/** "98765 43210": the way people say it. */
export function digitGroups(raw: string): string {
  const d = mobileDigits(raw);
  return d ? `${d.slice(0, 5)} ${d.slice(5)}` : raw;
}

// ── Dishes ──────────────────────────────────────────────────────────────────
export type NewLine = Omit<DraftLine, 'key' | 'notes'> & { notes?: string };
const sameDish = (a: NewLine, b: NewLine) =>
  a.menuItemId === b.menuItemId && a.comboId === b.comboId && a.variantId === b.variantId && [...a.optionIds].sort().join() === [...b.optionIds].sort().join();
/** Adds to the same dish when it has no note of its own: "one without onion" stays separate. */
export function addLine(lines: DraftLine[], add: NewLine): DraftLine[] {
  const at = add.notes ? -1 : lines.findIndex((l) => !l.notes && sameDish(l, add));
  if (at < 0) return [...lines, { ...add, notes: add.notes ?? '', key: newId() }];
  return lines.map((l, i) => (i === at ? { ...l, quantity: Math.min(MAX_PER_DISH, l.quantity + add.quantity) } : l));
}
export const setQuantity = (lines: DraftLine[], key: string, quantity: number): DraftLine[] =>
  quantity < 1 ? lines.filter((l) => l.key !== key) : lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(MAX_PER_DISH, quantity) } : l));
export const comboLine = (c: Combo): NewLine => ({ menuItemId: null, comboId: c.id, name: c.name, variantId: null, optionIds: [], options: null, unitPrice: c.price, quantity: 1 });
export const needsChoices = (i: MenuItem) => (i.variants?.length ?? 0) > 0 || (i.modifierGroups?.length ?? 0) > 0;
export const priceFrom = (i: MenuItem) => (i.variants?.length ? Math.min(...i.variants.map((v) => v.price)) : i.price);

/** The size and add-ons chosen for one dish. */
export interface Choices { sizeId: string | null; optionIds: string[]; quantity: number }
export const leastOf = (g: Group) => Math.max(g.minSelect, g.required ? 1 : 0);
/** The default size, and the default add-ons as far as the group allows. */
export function startChoices(i: MenuItem): Choices {
  const sizes = i.variants ?? [];
  return {
    sizeId: (sizes.find((v) => v.isDefault && v.isAvailable) ?? sizes.find((v) => v.isAvailable))?.id ?? null, quantity: 1,
    optionIds: (i.modifierGroups ?? []).flatMap((g) => { const own = g.options.filter((o) => o.isDefault && o.isAvailable); return own.slice(0, g.maxSelect > 0 ? g.maxSelect : own.length).map((o) => o.id); }),
  };
}
const chosenIn = (g: Group, ids: string[]) => g.options.filter((o) => ids.includes(o.id)).length;
export const groupFull = (g: Group, ids: string[]) => g.maxSelect > 1 && chosenIn(g, ids) >= g.maxSelect;
export function toggleOption(g: Group, id: string, ids: string[]): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  if (groupFull(g, ids)) return ids;
  return [...(g.maxSelect === 1 ? ids.filter((x) => !g.options.some((o) => o.id === x)) : ids), id];
}
export const groupHint = (g: Group) => {
  const least = leastOf(g);
  return least > 0 && g.maxSelect === least ? `Choose ${least}`
    : least > 0 ? (g.maxSelect > 0 ? `Choose at least ${least}, up to ${g.maxSelect}` : `Choose at least ${least}`)
    : g.maxSelect > 0 ? `Optional, up to ${g.maxSelect}` : 'Optional';
};
export const choicesDone = (i: MenuItem, x: Choices) =>
  (!i.variants?.length || !!i.variants.find((v) => v.id === x.sizeId)?.isAvailable) && (i.modifierGroups ?? []).every((g) => chosenIn(g, x.optionIds) >= leastOf(g));
export function itemLine(i: MenuItem, x?: Choices): NewLine {
  const size = i.variants?.find((v) => v.id === x?.sizeId);
  const extra = (i.modifierGroups ?? []).flatMap((g) => g.options).filter((o) => x?.optionIds.includes(o.id));
  return {
    menuItemId: i.id, comboId: null, name: i.name, variantId: size?.id ?? null, optionIds: extra.map((o) => o.id),
    options: [size?.name, ...extra.map((o) => o.name)].filter(Boolean).join(', ') || null,
    unitPrice: (size?.price ?? i.price) + extra.reduce((n, o) => n + o.priceDelta, 0), quantity: x?.quantity ?? 1,
  };
}

/** An earlier order as new lines, and the names of what cannot be ordered any more. */
export function fromPastLines(items: PastLine[], menu: PhoneMenu | null): { lines: DraftLine[]; missing: string[] } {
  const here = menu && new Set([...menu.categories.flatMap((c) => c.items), ...menu.combos].map((x) => x.id));
  const missing: string[] = [];
  let lines: DraftLine[] = [];
  for (const { available, ...i } of items) {
    const id = i.menuItemId ?? i.comboId;
    if (!available || !id || (here && !here.has(id))) missing.push(i.options ? `${i.name} (${i.options})` : i.name);
    else lines = addLine(lines, { ...i, notes: i.notes ?? '' });
  }
  return { lines, missing };
}

/** Dishes for the search text (every word must match), best match first; or one category. */
export function findItems(menu: PhoneMenu, query: string, categoryId: string | null): MenuItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return menu.categories.filter((c) => !categoryId || c.id === categoryId).flatMap((c) => c.items);
  const text = words.join(' ');
  const rank = (name: string) => (name.startsWith(text) ? 0 : name.split(/\s+/).some((w) => w.startsWith(words[0]!)) ? 1 : 2);
  const seen = new Set<string>();
  return menu.categories.flatMap((c) => c.items)
    .filter((i) => !seen.has(i.id) && seen.add(i.id) && words.every((w) => i.name.toLowerCase().includes(w)))
    .map((i) => ({ i, r: rank(i.name.toLowerCase()) })).sort((a, b) => a.r - b.r).map((x) => x.i);
}
/** Every typed word must be in the name, a branch or a city. */
export function findPlaces(all: Place[], query: string): Place[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return all.filter((r) => { const text = [r.name, ...r.branches.flatMap((b) => [b.name, b.city ?? ''])].join(' ').toLowerCase(); return words.every((w) => text.includes(w)); });
}

// ── What goes to the server ─────────────────────────────────────────────────
const hasAddress = (d: Draft) => !!(d.addressId || d.address);
export const addressText = (a: NewAddress) => [a.line1, a.line2, a.landmark, a.city].filter(Boolean).join(', ');
/** The furthest step the draft is complete enough for. */
export function furthestStep(d: Draft): Step {
  if (!mobileDigits(d.phone) || !d.callerName.trim()) return 'caller';
  if (!d.fulfillmentType || (d.fulfillmentType === 'DELIVERY' && !hasAddress(d))) return 'place';
  return d.lines.length ? 'confirm' : 'items';
}
const place = (d: Draft) => (d.fulfillmentType !== 'DELIVERY' ? {} : d.addressId ? { addressId: d.addressId } : { address: d.address ?? undefined });
const sentLines = (d: Draft) => d.lines.map((l) => {
  const rest = { quantity: l.quantity, notes: l.notes.trim() || undefined };
  return l.comboId ? { comboId: l.comboId, ...rest } : { menuItemId: l.menuItemId!, variantId: l.variantId, optionIds: l.optionIds, ...rest };
});
/** Null while there is nothing to price: pickup without dishes, or delivery without an address. */
export function quoteInput(d: Draft) {
  const phone = mobileDigits(d.phone);
  if (!d.fulfillmentType || !phone) return null;
  if (d.fulfillmentType === 'DELIVERY' ? !hasAddress(d) : !d.lines.length) return null;
  return {
    branchId: d.branchId, fulfillmentType: d.fulfillmentType, ...place(d), lines: sentLines(d).map((l) => ({ ...l, notes: undefined })), scheduledFor: d.scheduledFor,
    couponCode: d.couponCode ?? undefined, phone: `+91${phone}`, phoneOrderId: d.edit?.id,
  };
}
export const orderInput = (d: Draft) => ({
  phone: `+91${mobileDigits(d.phone)}`, callerName: d.callerName.trim(), branchId: d.branchId, fulfillmentType: d.fulfillmentType!, ...place(d),
  lines: sentLines(d), notes: d.notes.trim() || undefined, scheduledFor: d.scheduledFor, couponCode: d.couponCode ?? undefined,
  clientRequestId: d.requestId, expiresInMin: d.expiresInMin,
});
export function draftFromDetail({ phoneOrder: row, draft: o }: Detail): { draft: Draft; missing: string[] } {
  const { lines, missing } = fromPastLines(o.lines, null);
  return {
    missing,
    draft: {
      ...emptyDraft(o.branchId), step: 'items', phone: row.phone, callerName: row.callerName, fulfillmentType: o.fulfillmentType,
      addressId: o.addressId, addressLine: o.address?.line ?? '', lines, notes: o.notes ?? '', scheduledFor: o.scheduledFor, couponCode: o.couponCode,
      edit: { id: row.id, code: row.code },
    },
  };
}

/** Why this step is not finished, or null. */
export function unfinished(d: Draft, q: { quote: Quote | null; updating: boolean; error: string | null }, confirmed: boolean): string | null {
  if (d.step === 'caller') return !mobileDigits(d.phone) ? 'Enter the customer’s 10-digit mobile number.' : !d.callerName.trim() ? 'Ask for the customer’s name.' : null;
  if (d.step === 'place') {
    if (!d.fulfillmentType) return 'Choose pickup or delivery.';
    if (d.fulfillmentType === 'PICKUP') return null;
    if (!quoteInput(d)) return 'Choose or add the delivery address.';
    if (q.updating) return 'Checking the delivery area. One moment.';
    // A failed check does not hold up the call: the last step prices the order again and cannot be passed without it.
    return !q.error && q.quote?.serviceable === false ? 'You do not deliver to this address. Offer pickup, or check the pin.' : null;
  }
  if (!d.lines.length) return 'Add at least one dish.';
  if (d.step === 'items') return null;
  if (q.error) return q.error;
  if (!q.quote || q.updating) return 'Checking the price. One moment.';
  if (q.quote.minOrderShort > 0 || q.quote.problems.length) return 'Fix the points above first.';
  return confirmed ? null : 'Read the order to the customer, then tick “Customer confirmed”.';
}

// ── Times ───────────────────────────────────────────────────────────────────
const IST_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;
const QUARTER = 15 * 60_000;
/** Day and minute of the day in India. Days count from 1 January 1970. */
export const istParts = (iso: string | number) => { const t = new Date(iso).getTime() + IST_MS; return { day: Math.floor(t / DAY_MS), min: Math.floor((t % DAY_MS) / 60_000) }; };
export const istInstant = (dayNo: number, min: number) => new Date(dayNo * DAY_MS + min * 60_000 - IST_MS).toISOString();
/** An hour from now, on a quarter of an hour. */
export const inAnHour = (now = Date.now()) => new Date(Math.ceil((now + 4 * QUARTER) / QUARTER) * QUARTER).toISOString();
export const whenText = (iso: string, now = Date.now()) => `${day(iso) === day(new Date(now)) ? 'today' : day(iso)} at ${clock(iso)}`;
/** "9:05", or "1:02:00" for the long links of orders with a set time. */
export function countdown(ms: number): string {
  const s = Math.ceil(ms / 1000), pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** What staff say before saving, one sentence each. The dishes are shown as a list between them. */
export function readBack(d: Draft, quote: Quote, branchName: string) {
  return {
    before: [`${d.callerName.trim()}, your number is ${digitGroups(d.phone)}.`, 'You ordered:'],
    dishes: d.lines.map((l) => [`${l.quantity} ${l.name}`, l.options, l.notes.trim() && `note: ${l.notes.trim()}`].filter(Boolean).join(', ')),
    after: [
      ...(quote.gift ? [`You also get a free ${quote.gift}.`] : []),
      ...(d.notes.trim() ? [`For the kitchen: ${d.notes.trim()}.`] : []),
      d.fulfillmentType === 'DELIVERY' ? `We deliver to ${d.addressLine}.` : `You collect it from ${branchName}.`,
      d.fulfillmentType === 'DELIVERY' && quote.delivery > 0 ? `The total is ${exact(quote.total)}, with ${exact(quote.delivery)} for delivery.` : `The total is ${exact(quote.total)}.`,
      d.scheduledFor ? `It is for ${whenText(d.scheduledFor)}.` : quote.etaMin ? `It takes about ${quote.etaMin} minutes after you pay.` : 'We start as soon as you have paid.',
      'I am sending you a payment link now. We start cooking after you pay.',
    ],
  };
}

// ── The list ────────────────────────────────────────────────────────────────
export const STAGE: Record<Stage, { label: string; tone: Tone }> = {
  NOT_SENT: { label: 'Not sent', tone: 'warning' }, SENT: { label: 'Sent', tone: 'info' }, OPENED: { label: 'Opened', tone: 'primary' },
  PAYING: { label: 'Paying', tone: 'primary' }, PAID: { label: 'Paid, in the kitchen', tone: 'success' }, EXPIRED: { label: 'Expired', tone: 'neutral' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' }, NOT_MINE: { label: 'Customer said it is not theirs', tone: 'danger' },
};
/** Orders that became paid since the last look. Nothing on the first look. */
export const newlyPaid = (before: Map<string, string> | null, rows: PhoneRow[]): PhoneRow[] =>
  before ? rows.filter((r) => r.stage === 'PAID' && before.has(r.id) && before.get(r.id) !== 'PAID') : [];
export const isWaiting = (r: Pick<PhoneRow, 'stage'>) => ['NOT_SENT', 'SENT', 'OPENED', 'PAYING'].includes(r.stage);
/** The link can be sent: nobody is paying, and the time is not over. */
export const canSend = (r: Pick<PhoneRow, 'stage'>) => isWaiting(r) && r.stage !== 'PAYING';
/** Time is nearly up and no payment is under way. */
export const shouldCall = (r: PhoneRow, now: number) =>
  ['NOT_SENT', 'SENT', 'OPENED'].includes(r.stage) && Date.parse(r.expiresAt) - now <= 5 * 60_000 && Date.parse(r.expiresAt) > now;
/** What the page of one phone order says first. */
export function headline(r: PhoneRow): { title: string; body: string } {
  return r.stage === 'PAID' ? { title: `${r.code} is paid`, body: 'The kitchen has the order. You can end the call.' }
    : r.stage === 'PAYING' ? { title: 'The customer is paying', body: 'The kitchen gets the order as soon as the payment is confirmed.' }
    : isWaiting(r) && (r.text === 'SENT' || r.sendCount > 0) ? { title: `${r.code} is saved`, body: 'The customer has the payment link. The kitchen gets the order after they pay.' }
    : isWaiting(r) ? { title: `${r.code} is saved`, body: 'Now send the payment link. The kitchen gets the order after the customer pays.' }
    : { title: `${r.code} is closed`, body: r.problem ?? 'The payment link no longer works.' };
}

// ── A new address ───────────────────────────────────────────────────────────
/** The address form. It becomes an address once it has a street and a pin. */
export interface Entry { label: string; line1: string; line2: string; city: string; state: string; postalCode: string; pin: { lat: number; lng: number } | null }
export const EMPTY_ENTRY: Entry = { label: 'Home', line1: '', line2: '', city: '', state: '', postalCode: '', pin: null };
export function toAddress(e: Entry): NewAddress | null {
  if (e.line1.trim().length < 2 || !e.pin) return null;
  const text = (s: string) => s.trim() || undefined;
  return { line1: e.line1.trim(), line2: text(e.line2), city: text(e.city), state: text(e.state), postalCode: text(e.postalCode), label: text(e.label), ...e.pin };
}
interface Area { postalCode: string; city: string }
const pinCode = (s: string) => /^[1-9]\d{5}$/.exec(s.replace(/\s/g, ''))?.[0];
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}]/gu, '');
/** A warning when the pin and the typed PIN code (or else town) are clearly apart; null when they agree or it cannot be known. */
export function areaNote(pin: Area, typed: Area): string | null {
  const [pinPin, typedPin] = [pinCode(pin.postalCode), pinCode(typed.postalCode)];
  const [pinTown, typedTown] = [plain(pin.city), plain(typed.city)];
  // The first three digits are the postal district.
  const apart = pinPin && typedPin ? pinPin.slice(0, 3) !== typedPin.slice(0, 3) : !!pinTown && !!typedTown && !pinTown.includes(typedTown) && !typedTown.includes(pinTown);
  if (!apart) return null;
  const name = (a: Area, code?: string) => [a.city.trim(), code].filter(Boolean).join(' ');
  return `The pin looks to be in ${name(pin, pinPin)}, but you typed ${name(typed, typedPin)}. Please check that both are right.`;
}
