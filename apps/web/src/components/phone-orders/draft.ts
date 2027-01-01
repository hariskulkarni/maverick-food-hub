/** The phone order being typed in: pure helpers, no DOM apart from sessionStorage in load/save. */
import type {
  PhoneOrderAddress, PhoneOrderDetail, PhoneOrderInput, PhoneOrderPastLine, PhoneOrderQuote, PhoneOrderQuoteInput, PhoneOrderRow,
} from '@/lib/phone-order';
import { DEFAULT_EXPIRY_MIN } from '@/lib/phone-order';
import type { AddToCartSelection, CustomizableItem } from '@/app/(customer)/menu/item-customize-modal';
import { exactMoney } from '@/lib/checkout-helpers';
import { istDayKey, istTodayKey } from '@/lib/ist';
import { fmtDate } from '@/lib/utils';

export const STEPS = ['caller', 'place', 'items', 'confirm'] as const;
export type Step = (typeof STEPS)[number];
export const STEP_LABEL: Record<Step, string> = { caller: 'Customer', place: 'Pickup or delivery', items: 'Dishes', confirm: 'Read back' };

export interface MenuItem extends CustomizableItem { description?: string | null; isAvailable: boolean; /** Why it cannot be added at the time of this order, when it is not sold out. */ notServed?: string | null }
export interface MenuCombo { id: string; name: string; price: number; description?: string | null; isAvailable?: boolean }
export interface Menu {
  branch: { id: string; name: string; open: boolean; pickup: boolean; delivery: boolean; /** Orders for a set time are allowed. */ later?: boolean };
  categories: { id: string; name: string; items: MenuItem[] }[];
  combos: MenuCombo[];
}

export interface DraftLine {
  key: string;
  menuItemId: string | null;
  comboId: string | null;
  variantId: string | null;
  optionIds: string[];
  /** Size and add-ons in words. */
  options: string | null;
  name: string;
  unitPrice: number;
  quantity: number;
  notes: string;
}

export interface Draft {
  step: Step;
  /** As typed or pasted. */
  phone: string;
  callerName: string;
  branchId: string;
  fulfillmentType: 'PICKUP' | 'DELIVERY' | null;
  addressId: string | null;
  address: PhoneOrderAddress | null;
  /** The chosen address in words, to read back. */
  addressLine: string;
  lines: DraftLine[];
  notes: string;
  /** Instant, or null for as soon as possible. */
  scheduledFor: string | null;
  couponCode: string | null;
  expiresInMin: number;
  requestId: string;
  /** Set while changing an order that already has a link. */
  edit: { id: string; code: string } | null;
}

/** Unique inside this browser; the server only needs it to recognise a repeated request. */
export const newId = () => crypto.randomUUID?.() ?? `po-${Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('-')}`;

export const emptyDraft = (branchId: string): Draft => ({
  step: 'caller', phone: '', callerName: '', branchId, fulfillmentType: null, addressId: null, address: null, addressLine: '',
  lines: [], notes: '', scheduledFor: null, couponCode: null, expiresInMin: DEFAULT_EXPIRY_MIN, requestId: newId(), edit: null,
});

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

// ── Dishes ──

export type NewLine = Omit<DraftLine, 'key' | 'notes'> & { notes?: string };
const MAX_QTY = 50;
const sameDish = (a: NewLine, b: NewLine) =>
  a.menuItemId === b.menuItemId && a.comboId === b.comboId && a.variantId === b.variantId &&
  [...a.optionIds].sort().join() === [...b.optionIds].sort().join();

/** Adds to the same dish when it has no note of its own: "one without onion" stays separate. */
export function addLine(lines: DraftLine[], add: NewLine): DraftLine[] {
  const at = add.notes ? -1 : lines.findIndex((l) => !l.notes && sameDish(l, add));
  if (at < 0) return [...lines, { ...add, notes: add.notes ?? '', key: newId() }];
  return lines.map((l, i) => (i === at ? { ...l, quantity: Math.min(MAX_QTY, l.quantity + add.quantity) } : l));
}

export const setQuantity = (lines: DraftLine[], key: string, quantity: number): DraftLine[] =>
  quantity < 1 ? lines.filter((l) => l.key !== key) : lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(MAX_QTY, quantity) } : l));

export const itemLine = (item: MenuItem, sel?: AddToCartSelection): NewLine => ({
  menuItemId: item.id, comboId: null, name: item.name,
  variantId: sel?.selectedVariantId ?? null,
  optionIds: sel?.selectedModifierOptionIds ?? [],
  options: [sel?.variantName, sel?.modifiersSummary].filter(Boolean).join(', ') || null,
  unitPrice: sel?.unitPrice ?? item.price,
  quantity: sel?.quantity ?? 1,
});

export const comboLine = (c: MenuCombo): NewLine => ({
  menuItemId: null, comboId: c.id, name: c.name, variantId: null, optionIds: [], options: null, unitPrice: c.price, quantity: 1,
});

export const needsChoices = (i: MenuItem) => (i.variants?.length ?? 0) > 0 || (i.modifierGroups?.length ?? 0) > 0;

/** An earlier order as new lines, and the names of what cannot be ordered any more. */
export function fromPastLines(items: PhoneOrderPastLine[], menu: Menu | null): { lines: DraftLine[]; missing: string[] } {
  const here = menu && new Set([...menu.categories.flatMap((c) => c.items), ...menu.combos].map((x) => x.id));
  const missing: string[] = [];
  let lines: DraftLine[] = [];
  for (const i of items) {
    const id = i.menuItemId ?? i.comboId;
    if (!i.available || !id || (here && !here.has(id))) missing.push(i.options ? `${i.name} (${i.options})` : i.name);
    else lines = addLine(lines, { ...i, notes: i.notes ?? '' });
  }
  return { lines, missing };
}

/** Dishes for the search text (every word must match), best match first; or one category. */
export function findItems(menu: Menu, query: string, categoryId: string | null): MenuItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return menu.categories.filter((c) => !categoryId || c.id === categoryId).flatMap((c) => c.items);
  const text = words.join(' ');
  const rank = (name: string) => (name.startsWith(text) ? 0 : name.split(/\s+/).some((w) => w.startsWith(words[0])) ? 1 : 2);
  const seen = new Set<string>();
  return menu.categories
    .flatMap((c) => c.items)
    .filter((i) => !seen.has(i.id) && seen.add(i.id) && words.every((w) => i.name.toLowerCase().includes(w)))
    .map((i) => ({ i, r: rank(i.name.toLowerCase()) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.i);
}

// ── What goes to the server ──

const hasAddress = (d: Draft) => Boolean(d.addressId || d.address);

/** The furthest step the draft is complete enough for. */
export function furthestStep(d: Draft): Step {
  if (!mobileDigits(d.phone) || !d.callerName.trim()) return 'caller';
  if (!d.fulfillmentType || (d.fulfillmentType === 'DELIVERY' && !hasAddress(d))) return 'place';
  return d.lines.length ? 'confirm' : 'items';
}

const place = (d: Draft) => (d.fulfillmentType !== 'DELIVERY' ? {} : d.addressId ? { addressId: d.addressId } : { address: d.address ?? undefined });

const sentLines = (d: Draft): PhoneOrderInput['lines'] =>
  d.lines.map((l) => {
    const rest = { quantity: l.quantity, notes: l.notes.trim() || undefined };
    return l.comboId ? { comboId: l.comboId, ...rest } : { menuItemId: l.menuItemId!, variantId: l.variantId, optionIds: l.optionIds, ...rest };
  });

/** Null while there is nothing to price: pickup without dishes, or delivery without an address. */
export function quoteInput(d: Draft): PhoneOrderQuoteInput | null {
  const phone = mobileDigits(d.phone);
  if (!d.fulfillmentType || !phone) return null;
  if (d.fulfillmentType === 'DELIVERY' ? !hasAddress(d) : !d.lines.length) return null;
  return {
    branchId: d.branchId, fulfillmentType: d.fulfillmentType, ...place(d), lines: sentLines(d).map((l) => ({ ...l, notes: undefined })), scheduledFor: d.scheduledFor,
    couponCode: d.couponCode ?? undefined, phone: `+91${phone}`, phoneOrderId: d.edit?.id,
  };
}

export const orderInput = (d: Draft): PhoneOrderInput => ({
  phone: `+91${mobileDigits(d.phone)}`, callerName: d.callerName.trim(), branchId: d.branchId, fulfillmentType: d.fulfillmentType!, ...place(d),
  lines: sentLines(d), notes: d.notes.trim() || undefined, scheduledFor: d.scheduledFor, couponCode: d.couponCode ?? undefined,
  clientRequestId: d.requestId, expiresInMin: d.expiresInMin,
});

export function draftFromDetail({ phoneOrder: row, draft: o }: PhoneOrderDetail): { draft: Draft; missing: string[] } {
  const { lines, missing } = fromPastLines(o.lines, null);
  const draft: Draft = {
    ...emptyDraft(o.branchId), step: 'items', phone: row.phone, callerName: row.callerName, fulfillmentType: o.fulfillmentType,
    addressId: o.addressId, addressLine: o.address?.line ?? '', lines, notes: o.notes ?? '', scheduledFor: o.scheduledFor, couponCode: o.couponCode,
    edit: { id: row.id, code: row.code },
  };
  return { draft, missing };
}

// ── Reading back ──

export const whenText = (iso: string) => {
  const time = fmtDate(iso, { hour: 'numeric', minute: '2-digit' });
  return istDayKey(new Date(iso)) === istTodayKey() ? `today at ${time}` : `${fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long' })} at ${time}`;
};

/** What staff say before sending the link, one sentence each. The dishes are shown as a list between them. */
export function readBack(d: Draft, quote: PhoneOrderQuote, branchName: string) {
  return {
    before: [`${d.callerName.trim()}, your number is ${digitGroups(d.phone)}.`, 'You ordered:'],
    dishes: d.lines.map((l) => [`${l.quantity} ${l.name}`, l.options, l.notes.trim() && `note: ${l.notes.trim()}`].filter(Boolean).join(', ')),
    after: [
      ...(quote.gift ? [`You also get a free ${quote.gift}.`] : []),
      ...(d.notes.trim() ? [`For the kitchen: ${d.notes.trim()}.`] : []),
      d.fulfillmentType === 'DELIVERY' ? `We deliver to ${d.addressLine}.` : `You collect it from ${branchName}.`,
      `The total is ${exactMoney(quote.total)}${d.fulfillmentType === 'DELIVERY' && quote.delivery > 0 ? `, with ${exactMoney(quote.delivery)} for delivery` : ''}.`,
      d.scheduledFor
        ? `It is for ${whenText(d.scheduledFor)}.`
        : quote.etaMin ? `It takes about ${quote.etaMin} minutes after you pay.` : 'We start as soon as you have paid.',
      'I am sending you a payment link now. We start cooking after you pay.',
    ],
  };
}

// ── The list ──

/** Orders that became paid since the last look. Nothing on the first look. */
export const newlyPaid = (before: Map<string, string> | null, rows: PhoneOrderRow[]): PhoneOrderRow[] =>
  before ? rows.filter((r) => r.stage === 'PAID' && before.has(r.id) && before.get(r.id) !== 'PAID') : [];

export const isWaiting = (r: PhoneOrderRow) => ['NOT_SENT', 'SENT', 'OPENED', 'PAYING'].includes(r.stage);

const CALL_WITHIN_MS = 5 * 60_000;
/** Time is nearly up and no payment is under way. */
export const shouldCall = (r: PhoneOrderRow, now: number) =>
  ['NOT_SENT', 'SENT', 'OPENED'].includes(r.stage) && Date.parse(r.expiresAt) - now <= CALL_WITHIN_MS && Date.parse(r.expiresAt) > now;

// ── Kept in this tab so a reload during the call loses nothing ──

const KEY = 'phone-order-draft';

export function saveDraft(restaurantId: string, d: Draft): void {
  try { sessionStorage.setItem(KEY, JSON.stringify({ restaurantId, d })); } catch { /* storage off: the form still works */ }
}

export function clearDraft(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* nothing was kept */ }
}

/** Which restaurant this tab was taking an order for, so a reload during a call returns to it. */
export function keptRestaurantId(): string | null {
  try { return (JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { restaurantId?: string } | null)?.restaurantId ?? null; } catch { return null; }
}

/** The kept draft, unless it belongs to another restaurant or a branch that is gone. */
export function loadDraft(restaurantId: string, branchIds: string[]): Draft | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { restaurantId: string; d: Draft } | null;
    if (kept?.restaurantId !== restaurantId || !branchIds.includes(kept.d.branchId)) return null;
    return { ...emptyDraft(kept.d.branchId), ...kept.d };
  } catch {
    return null;
  }
}
