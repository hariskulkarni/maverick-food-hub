/** Promotions as the server sends them, and the rules of their screens. No React here: the website's tests run this file. */
import { money } from './format';
import { plural } from './menu-rules';
import { inHours, rowsWindow, windowProblem, windowRows, type Hours, type Window } from './offers-when';
import type { Tone } from './tone';

export type OfferType = 'PERCENTAGE' | 'FIXED' | 'BUY_X_GET_Y' | 'COMBO_DISCOUNT' | 'FREE_ITEM_ABOVE' | 'FIRST_ORDER' | 'REPEAT_CUSTOMER' | 'DINE_IN_TO_ONLINE' | 'ONLINE_TO_DINE_IN';
export type Channel = 'ANY' | 'ONLINE' | 'DINE_IN';
export type Fulfillment = 'DELIVERY' | 'PICKUP' | 'DINE_IN';
export type Scope = 'ALL' | 'CATEGORY' | 'ITEMS';
export interface Dish { id: string; name: string; branchId: string; categoryId: string; price: number; isAvailable: boolean; isVeg?: boolean; thumb: string | null }
export interface Offer {
  id: string; name: string; description: string | null; type: OfferType; code: string | null; percentOff: number | null; flatOff: number | null;
  maxDiscount: number | null; minOrderAmount: number | null; rewardConfig: Record<string, unknown> | null; restaurantId: string | null; branchId: string | null;
  issuedChannel: Channel; redeemChannel: Channel; minCustomerOrders: number; validFrom: string; validTo: string | null; usageLimit: number | null; usedCount: number;
  perUserLimit: number; isActive: boolean; priority: number; autoApply: boolean; stackable: boolean; imageUrl: string | null; thumb: string | null;
  fulfillmentScope: Fulfillment[]; schedules: Hours[]; categoryIds: string[]; itemIds: string[];
}
export type HappyScope = 'RESTAURANT' | 'CATEGORY' | 'MENU_ITEM' | 'COMBO';
export type HappyDiscount = 'PERCENTAGE' | 'FIXED_PRICE' | 'FIXED_AMOUNT_OFF';
export interface HappyHour {
  id: string; name: string; description: string | null; scope: HappyScope; categoryId: string | null; menuItemId: string | null; comboId: string | null;
  discountType: HappyDiscount; percentOff: number | null; fixedPrice: number | null; amountOff: number | null; minPrice: number | null;
  validFrom: string; validTo: string | null; isActive: boolean; priority: number; lifecycle: 'active' | 'upcoming' | 'expired'; schedules: Hours[];
}
export interface Combo { id: string; name: string; slug: string; description: string | null; price: number; imageUrl: string | null; thumb: string | null; isAvailable: boolean; sortOrder: number; items: { menuItemId: string; quantity: number }[] }
export interface Freebie { id: string; menuItemId: string; itemName: string; name: string; minOrderAmount: number; stock: number; totalGranted: number; isActive: boolean; sortOrder: number }
export type Kind = 'frequently_together' | 'complete_meal' | 'add_drink' | 'add_dessert' | 'add_side';
export interface CrossSell { id: string; parentItemId: string; suggestedItemId: string; sortOrder: number; surface: string; kind: string; source: string; isActive: boolean }
export interface Promotions {
  restaurantId: string; branches: { id: string; name: string; isActive: boolean }[]; categories: { id: string; name: string; branchId: string }[]; dishes: Dish[];
  offers: Offer[]; offerNumbers: { redemptionsThisMonth: number; topPerformerName: string | null; topPerformerUsedCount: number };
  happyHours: HappyHour[]; happyHourSavings: number; comboNames: { id: string; name: string; branchId: string; price: number }[];
  comboBranchId: string | null; combos: Combo[]; allowFreebies: boolean; freebieBranchId: string | null; freebies: Freebie[]; crossSells: CrossSell[];
  others: { coupons: number; campaigns: number; challenges: number };
}

const min = (v: string, least: number) => Math.max(least, Math.floor(Number(v)) || 0);
const typed = (v: number | null | undefined) => (v ? String(v) : '');
const sum = (v: string) => Number(v) || 0;
/** What differs from the start, so that a change made elsewhere meanwhile is not undone. */
export const changes = <T extends object>(now: T, start: T): Partial<T> =>
  Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(start[k as keyof T]))) as Partial<T>;

// ── What an offer is ────────────────────────────────────────────────────────
export const OFFER_TYPES = [
  { id: 'PERCENTAGE', label: 'Percentage', icon: 'pricetag-outline', hint: 'A percentage off the order, with a limit if you like.' },
  { id: 'FIXED', label: 'Amount off', icon: 'cash-outline', hint: 'A fixed amount in rupees off the order.' },
  { id: 'BUY_X_GET_Y', label: 'Buy some, get some', icon: 'gift-outline', hint: 'Buy a number of dishes, get others free or cheaper.' },
  { id: 'COMBO_DISCOUNT', label: 'Dishes together', icon: 'layers-outline', hint: 'Some dishes together for one lower price.' },
  { id: 'FREE_ITEM_ABOVE', label: 'Free dish', icon: 'ice-cream-outline', hint: 'A dish is free from an order amount you choose.' },
  { id: 'FIRST_ORDER', label: 'First order', icon: 'sparkles-outline', hint: 'Only for the very first order of a customer.' },
  { id: 'REPEAT_CUSTOMER', label: 'Repeat customer', icon: 'repeat-outline', hint: 'After a number of completed orders.' },
  { id: 'DINE_IN_TO_ONLINE', label: 'From the table to online', icon: 'globe-outline', hint: 'Handed out at the table, used for an online order.' },
  { id: 'ONLINE_TO_DINE_IN', label: 'From online to the table', icon: 'storefront-outline', hint: 'Handed out online, used in the restaurant.' },
] as const satisfies { id: OfferType; label: string; icon: string; hint: string }[];
export const offerType = (t: OfferType) => OFFER_TYPES.find((x) => x.id === t)!;
/** Checkout uses offers online only: an offer for the table would never apply, so it cannot be made. */
export const CREATABLE = OFFER_TYPES.filter((t) => t.id !== 'ONLINE_TO_DINE_IN');
export const usable = (o: { type: OfferType; redeemChannel: Channel }) => o.type !== 'ONLINE_TO_DINE_IN' && o.redeemChannel !== 'DINE_IN';
export const NOT_USABLE = 'Offers used at the table do not work yet, so this offer applies to no order.';
const LOCKS: Partial<Record<OfferType, { issuedChannel: Channel; redeemChannel: Channel }>> = {
  DINE_IN_TO_ONLINE: { issuedChannel: 'DINE_IN', redeemChannel: 'ONLINE' },
  ONLINE_TO_DINE_IN: { issuedChannel: 'ONLINE', redeemChannel: 'DINE_IN' },
};
export const channelLocked = (t: OfferType) => !!LOCKS[t];
/** Types whose reward is a percentage or an amount. */
export const eitherOff = (t: OfferType) => t === 'FIRST_ORDER' || t === 'REPEAT_CUSTOMER' || t === 'DINE_IN_TO_ONLINE' || t === 'ONLINE_TO_DINE_IN';

export type State = 'running' | 'hours' | 'upcoming' | 'ended' | 'used' | 'unusable' | 'off';
export const STATES: Record<State, { label: string; tone: Tone }> = {
  running: { label: 'Running now', tone: 'success' }, hours: { label: 'Not at this hour', tone: 'info' }, upcoming: { label: 'Starts later', tone: 'info' },
  ended: { label: 'Ended', tone: 'neutral' }, used: { label: 'Used up', tone: 'warning' }, unusable: { label: 'Cannot be used yet', tone: 'warning' }, off: { label: 'Off', tone: 'neutral' },
};
export const expired = (o: { validTo: string | null }, now: number) => !!o.validTo && Date.parse(o.validTo) < now;
function periodState(o: { validFrom: string; validTo: string | null; isActive: boolean; schedules: Hours[] }, now: number): State {
  return expired(o, now) ? 'ended' : !o.isActive ? 'off' : Date.parse(o.validFrom) > now ? 'upcoming' : inHours(o.schedules, now) ? 'running' : 'hours';
}
export function offerState(o: Offer, now: number): State {
  const s = periodState(o, now);
  return s === 'ended' || s === 'off' ? s : !usable(o) ? 'unusable' : o.usageLimit !== null && o.usedCount >= o.usageLimit ? 'used' : s;
}
export const happyState = periodState;
export const comboMissing = (c: Combo, dishes: Dish[]) => c.items.flatMap((i) => { const d = dishes.find((x) => x.id === i.menuItemId); return d && !d.isAvailable ? [d.name] : []; });

/** What a customer gets, in a few words. */
export function offerReward(o: Pick<Offer, 'type' | 'percentOff' | 'flatOff' | 'maxDiscount' | 'rewardConfig'>): string {
  const cfg = (o.rewardConfig ?? {}) as Record<string, any>;
  if (cfg.freeDelivery) return 'Free delivery';
  if (o.type === 'BUY_X_GET_Y') {
    const type = cfg.getDiscountType ?? 'PERCENT';
    const v = Number(cfg.getDiscountValue ?? cfg.getDiscountPct ?? 100);
    const buy = cfg.buyQty ?? 1;
    const get = cfg.getQty ?? 1;
    return type === 'PERCENT' ? (v >= 100 ? `Buy ${buy}, get ${get} free` : `Buy ${buy}, get ${get} at ${v}% off`) : type === 'FIXED' ? `Buy ${buy}, get ${get} at ${money(v)} off` : `Buy ${buy}, get ${get} for ${money(v)} each`;
  }
  if (o.type === 'COMBO_DISCOUNT') return `${plural((Array.isArray(cfg.items) ? cfg.items : []).reduce((n: number, i: any) => n + Number(i?.qty ?? 1), 0), 'dish', 'dishes')} for ${money(cfg.comboPrice)}`;
  if (o.type === 'FREE_ITEM_ABOVE') return `Free dish from ${money(cfg.threshold)}`;
  // The order of the checkout: the amount goes first when both are set.
  if (o.flatOff && o.type !== 'PERCENTAGE') return `${money(o.flatOff)} off`;
  return o.percentOff ? (o.maxDiscount ? `${o.percentOff}% off, up to ${money(o.maxDiscount)}` : `${o.percentOff}% off`) : 'No discount set';
}

// ── The form of an offer ────────────────────────────────────────────────────
export interface OfferDraft {
  name: string; description: string; type: OfferType; code: string; priority: string; isActive: boolean; autoApply: boolean; stackable: boolean;
  percentOff: string; flatOff: string; maxDiscount: string; branchId: string | null; categoryIds: string[]; itemIds: string[]; issuedChannel: Channel; redeemChannel: Channel;
  minOrderAmount: string; usageLimit: string; perUserLimit: string; minCustomerOrders: string; validFrom: string | null; validTo: string | null; imageUrl: string; fulfillmentScope: Fulfillment[];
  hours: Window;
  buyQty: string; buyScope: Scope; buyCategoryIds: string[]; buyItemIds: string[];
  getQty: string; getScope: Scope; getCategoryIds: string[]; getItemIds: string[];
  getDiscountType: 'PERCENT' | 'FIXED' | 'FIXED_PRICE'; getDiscountValue: string; getItemSelect: 'LOWER' | 'HIGHER' | 'SAME';
  together: { id: string; qty: number }[]; togetherPrice: string; giftId: string | null; giftFrom: string;
}
const ids = (v: unknown, one?: unknown): string[] => (Array.isArray(v) ? v : one ? [one] : []) as string[];

export function offerDraft(o: Partial<Offer> & { type: OfferType }): OfferDraft {
  const cfg = (o.rewardConfig ?? {}) as Record<string, any>;
  return {
    name: o.name ?? '', description: o.description ?? '', type: o.type, code: o.code ?? '', priority: String(o.priority ?? 0), isActive: o.isActive ?? true, autoApply: o.autoApply ?? false, stackable: o.stackable ?? false,
    percentOff: typed(o.percentOff), flatOff: typed(o.flatOff), maxDiscount: typed(o.maxDiscount), branchId: o.branchId ?? null, categoryIds: o.categoryIds ?? [], itemIds: o.itemIds ?? [],
    issuedChannel: o.issuedChannel ?? 'ANY', redeemChannel: o.redeemChannel ?? 'ANY', ...LOCKS[o.type],
    minOrderAmount: typed(o.minOrderAmount), usageLimit: typed(o.usageLimit), perUserLimit: String(o.perUserLimit ?? 1), minCustomerOrders: String(Math.max(1, o.minCustomerOrders ?? 1)),
    validFrom: o.validFrom ?? null, validTo: o.validTo ?? null, imageUrl: o.imageUrl ?? '', fulfillmentScope: o.fulfillmentScope ?? [], hours: rowsWindow(o.schedules ?? []),
    // An old offer names one dish on each side.
    buyQty: String(cfg.buyQty ?? 1), buyScope: cfg.buyScope ?? (cfg.buyItemId ? 'ITEMS' : 'ALL'), buyCategoryIds: ids(cfg.buyCategoryIds), buyItemIds: ids(cfg.buyItemIds, cfg.buyItemId),
    getQty: String(cfg.getQty ?? 1), getScope: cfg.getScope ?? (cfg.getItemId ? 'ITEMS' : 'ALL'), getCategoryIds: ids(cfg.getCategoryIds), getItemIds: ids(cfg.getItemIds, cfg.getItemId),
    getDiscountType: cfg.getDiscountType ?? 'PERCENT', getDiscountValue: String(cfg.getDiscountValue ?? cfg.getDiscountPct ?? 100), getItemSelect: cfg.getItemSelect ?? 'LOWER',
    together: (Array.isArray(cfg.items) ? cfg.items : []).filter((i: any) => i?.id).map((i: any) => ({ id: String(i.id), qty: Number(i.qty ?? 1) })), togetherPrice: typed(cfg.comboPrice),
    giftId: cfg.itemId || null, giftFrom: typed(cfg.threshold),
  };
}
/** Another type: the channels go back to open, or to what the type needs. The cap goes, as not every type shows it. */
export const withType = (type: OfferType): Partial<OfferDraft> => ({ type, maxDiscount: '', issuedChannel: 'ANY', redeemChannel: 'ANY', ...LOCKS[type] });

export function offerBody(d: OfferDraft) {
  const side = (s: 'buy' | 'get') => ({
    [`${s}Scope`]: d[`${s}Scope`], [`${s}CategoryIds`]: d[`${s}Scope`] === 'CATEGORY' ? d[`${s}CategoryIds`] : [], [`${s}ItemIds`]: d[`${s}Scope`] === 'ITEMS' ? d[`${s}ItemIds`] : [],
  });
  const positive = (v: string) => sum(v) || null;
  return {
    name: d.name.trim(), description: d.description.trim() || null, type: d.type, code: d.code.trim() || null, imageUrl: d.imageUrl || null, fulfillmentScope: d.fulfillmentScope,
    percentOff: positive(d.percentOff), flatOff: positive(d.flatOff), maxDiscount: positive(d.maxDiscount), minOrderAmount: positive(d.minOrderAmount),
    rewardConfig: d.type === 'BUY_X_GET_Y' ? { buyQty: min(d.buyQty, 1), getQty: min(d.getQty, 1), ...side('buy'), ...side('get'), getDiscountType: d.getDiscountType, getDiscountValue: sum(d.getDiscountValue), getItemSelect: d.getItemSelect }
      : d.type === 'COMBO_DISCOUNT' ? { items: d.together, comboPrice: sum(d.togetherPrice) }
      : d.type === 'FREE_ITEM_ABOVE' ? { itemId: d.giftId ?? '', threshold: sum(d.giftFrom) } : null,
    branchId: d.branchId, categoryIds: d.categoryIds, menuItemIds: d.itemIds, issuedChannel: d.issuedChannel, redeemChannel: d.redeemChannel,
    minCustomerOrders: d.type === 'REPEAT_CUSTOMER' ? min(d.minCustomerOrders, 1) : 0, validFrom: d.validFrom, validTo: d.validTo,
    usageLimit: min(d.usageLimit, 0) || null, perUserLimit: min(d.perUserLimit, 1), isActive: d.isActive, priority: Math.trunc(Number(d.priority)) || 0,
    autoApply: d.autoApply, stackable: d.stackable, schedules: windowRows(d.hours),
  };
}

export type Wrong = Record<string, string>;
const PERIOD = 'The end must be after the start.';
/** What keeps this offer from being saved, by field. An offer that is off may be incomplete, as on the server. */
export function offerWrong(d: OfferDraft, now: number): Wrong {
  const out: Wrong = {};
  const hours = windowProblem(d.hours);
  if (!d.name.trim()) out.name = 'Enter a name.';
  if (hours) out.hours = hours;
  if (Number(d.percentOff) > 100) out.percentOff = 'At most 100 percent.';
  if (!/^([A-Z0-9_-]{2,40})?$/.test(d.code.trim())) out.code = 'Use 2 to 40 letters, numbers, - or _ without spaces.';
  if (!d.isActive) return out;
  const lacks = (s: 'buy' | 'get') => (d[`${s}Scope`] === 'ITEMS' && !d[`${s}ItemIds`].length) || (d[`${s}Scope`] === 'CATEGORY' && !d[`${s}CategoryIds`].length);
  if (d.type === 'PERCENTAGE' && !sum(d.percentOff)) out.percentOff ??= 'Enter how many percent off customers get.';
  if (d.type === 'FIXED' && !sum(d.flatOff)) out.flatOff = 'Enter how many rupees off customers get.';
  if (eitherOff(d.type) && !sum(d.percentOff) && !sum(d.flatOff)) out.flatOff = 'Enter a percentage or an amount off.';
  if (d.type === 'BUY_X_GET_Y') {
    if (lacks('buy')) out.buy = 'Choose what customers must buy.';
    if (lacks('get')) out.get = 'Choose what customers get.';
    if (d.getDiscountType !== 'FIXED_PRICE' && !sum(d.getDiscountValue)) out.getDiscountValue = 'Enter the discount on the dishes customers get.';
    if (d.getDiscountType === 'PERCENT' && sum(d.getDiscountValue) > 100) out.getDiscountValue = 'At most 100 percent.';
  }
  if (d.type === 'COMBO_DISCOUNT') {
    if (d.together.reduce((n, i) => n + i.qty, 0) < 2) out.together = 'Choose at least two dishes.';
    if (!sum(d.togetherPrice)) out.togetherPrice = 'Enter the price for all of them.';
  }
  if (d.type === 'FREE_ITEM_ABOVE') {
    if (!d.giftId) out.giftId = 'Choose the dish customers get for free.';
    if (!sum(d.giftFrom)) out.giftFrom = 'Enter the order amount from which the dish is free.';
  }
  if (!d.code.trim() && !d.autoApply) out.code ??= 'Add a code, or let the offer apply by itself. Without one of them no customer can use it.';
  if (d.validTo && Date.parse(d.validTo) <= (d.validFrom ? Date.parse(d.validFrom) : now)) out.validTo = PERIOD;
  return out;
}

/** An order of real dishes that the offer should apply to, so the preview shows a real discount. */
export function exampleCart(d: OfferDraft, all: Dish[]) {
  const dishes = all.filter((i) => !d.branchId || i.branchId === d.branchId);
  const inScope = dishes.filter((i) => i.price > 0 && ((!d.itemIds.length && !d.categoryIds.length) || d.itemIds.includes(i.id) || d.categoryIds.includes(i.categoryId)));
  const qty = new Map<string, number>();
  const add = (id: string | null | undefined, n: number) => { if (id && n > 0) qty.set(id, (qty.get(id) ?? 0) + n); };
  const dish = (s: 'buy' | 'get') => inScope.find((i) => (d[`${s}Scope`] === 'ITEMS' ? d[`${s}ItemIds`].includes(i.id) : d[`${s}Scope`] === 'CATEGORY' ? d[`${s}CategoryIds`].includes(i.categoryId) : true))?.id;
  if (d.type === 'BUY_X_GET_Y') {
    add(dish('buy'), min(d.buyQty, 1));
    add(d.getItemSelect === 'SAME' ? dish('buy') : dish('get'), min(d.getQty, 1));
  } else if (d.type === 'COMBO_DISCOUNT') d.together.forEach((i) => add(i.id, i.qty));
  else if (d.type === 'FREE_ITEM_ABOVE') {
    const other = inScope.find((i) => i.id !== d.giftId);
    add(d.giftId, 1);
    if (other) add(other.id, Math.max(1, Math.ceil(sum(d.giftFrom) / other.price)));
  } else inScope.slice(0, 2).forEach((i) => add(i.id, 1));
  const lines = dishes.flatMap((i) => (qty.has(i.id) ? [{ menuItemId: i.id, categoryId: i.categoryId, unitPrice: i.price, quantity: qty.get(i.id)!, name: i.name }] : []));
  const total = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const least = sum(d.minOrderAmount);
  const more = lines.find((l) => l.menuItemId !== d.giftId);
  // Below the smallest order the offer does nothing, so the example buys more of its first dish.
  if (more && total < least) more.quantity += Math.ceil((least - total) / more.unitPrice);
  return lines;
}
export function previewBody(d: OfferDraft, dishes: Dish[], firstBranch: string | undefined) {
  const cart = exampleCart(d, dishes);
  // Dates, limits and the switch are shown in words; the example shows what the offer does while it runs.
  const { validFrom: _f, validTo: _t, schedules: _s, usageLimit: _u, ...draft } = offerBody(d);
  return {
    draft: { ...draft, isActive: true }, cart: cart.map(({ name: _n, ...l }) => l), channel: d.redeemChannel === 'DINE_IN' ? 'DINE_IN' : 'ONLINE',
    branchId: d.branchId ?? firstBranch ?? null, customerOrderCount: d.type === 'FIRST_ORDER' ? 0 : Math.max(1, draft.minCustomerOrders),
  };
}

// ── Happy hours ─────────────────────────────────────────────────────────────
export interface HappyDraft {
  name: string; description: string; priority: string; isActive: boolean; scope: HappyScope; categoryId: string | null; menuItemId: string | null; comboId: string | null;
  discountType: HappyDiscount; percentOff: string; fixedPrice: string; amountOff: string; minPrice: string; schedules: Hours[]; validFrom: string | null; validTo: string | null;
}
const window = (days: number[], startMin: number, endMin: number): Hours[] => days.map((dayOfWeek) => ({ dayOfWeek, startMin, endMin }));
export const HAPPY_PRESETS = [
  { name: 'Weekday evening', sub: 'Monday to Friday, 5 PM to 8 PM', hours: window([1, 2, 3, 4, 5], 1020, 1200) },
  { name: 'Weekend lunch', sub: 'Saturday and Sunday, 12 PM to 3 PM', hours: window([0, 6], 720, 900) },
  { name: 'Always', sub: 'All day, every day', hours: [] },
];
export const happyDraft = (r: Partial<HappyHour> = {}): HappyDraft => ({
  name: r.name ?? '', description: r.description ?? '', priority: String(r.priority ?? 0), isActive: r.isActive ?? true, scope: r.scope ?? 'RESTAURANT', categoryId: r.categoryId ?? null, menuItemId: r.menuItemId ?? null, comboId: r.comboId ?? null,
  discountType: r.discountType ?? 'PERCENTAGE', percentOff: typed(r.percentOff), fixedPrice: typed(r.fixedPrice), amountOff: typed(r.amountOff), minPrice: typed(r.minPrice),
  schedules: r.schedules ?? [], validFrom: r.validFrom ?? null, validTo: r.validTo ?? null,
});
export const happyBody = (d: HappyDraft) => ({
  name: d.name.trim(), description: d.description.trim() || null, priority: Math.trunc(Number(d.priority)) || 0, isActive: d.isActive, scope: d.scope,
  categoryId: d.scope === 'CATEGORY' ? d.categoryId : null, menuItemId: d.scope === 'MENU_ITEM' ? d.menuItemId : null, comboId: d.scope === 'COMBO' ? d.comboId : null,
  discountType: d.discountType, percentOff: d.discountType === 'PERCENTAGE' ? sum(d.percentOff) : null, fixedPrice: d.discountType === 'FIXED_PRICE' ? sum(d.fixedPrice) : null,
  amountOff: d.discountType === 'FIXED_AMOUNT_OFF' ? sum(d.amountOff) : null, minPrice: sum(d.minPrice) || null, schedules: d.schedules, validFrom: d.validFrom, validTo: d.validTo,
});
/** The changed fields. The server reads the reward and the scope only as a whole. */
export function happyChanges(d: HappyDraft, start: HappyDraft) {
  const now = happyBody(d);
  const diff = changes(now, happyBody(start));
  const { discountType, percentOff, fixedPrice, amountOff, scope, categoryId, menuItemId, comboId } = now;
  return {
    ...diff,
    ...('discountType' in diff || 'percentOff' in diff || 'fixedPrice' in diff || 'amountOff' in diff ? { discountType, percentOff, fixedPrice, amountOff } : {}),
    ...('scope' in diff || 'categoryId' in diff || 'menuItemId' in diff || 'comboId' in diff ? { scope, categoryId, menuItemId, comboId } : {}),
  };
}
export function happyWrong(d: HappyDraft, now: number): Wrong {
  const out: Wrong = {};
  const percent = sum(d.percentOff);
  if (d.name.trim().length < 2) out.name = 'Enter a name of at least 2 letters.';
  if (d.scope === 'CATEGORY' && !d.categoryId) out.target = 'Choose a category.';
  if (d.scope === 'MENU_ITEM' && !d.menuItemId) out.target = 'Choose a dish.';
  if (d.scope === 'COMBO' && !d.comboId) out.target = 'Choose a combo.';
  if (d.discountType === 'PERCENTAGE' && (percent <= 0 || percent > 100)) out.discount = 'Enter 1 to 100 percent.';
  if (d.discountType === 'FIXED_PRICE' && !sum(d.fixedPrice)) out.discount = 'Enter the new price.';
  if (d.discountType === 'FIXED_AMOUNT_OFF' && !sum(d.amountOff)) out.discount = 'Enter how many rupees off customers get.';
  if (d.schedules.length > 64) out.hours = 'These are too many hours. Remove some of them.';
  if (d.validTo && Date.parse(d.validTo) <= (d.validFrom ? Date.parse(d.validFrom) : now)) out.validTo = PERIOD;
  return out;
}
export const happyReward = (r: Pick<HappyHour, 'discountType' | 'percentOff' | 'fixedPrice' | 'amountOff'>) =>
  r.discountType === 'PERCENTAGE' ? `${r.percentOff ?? 0}% off` : r.discountType === 'FIXED_PRICE' ? `Now ${money(r.fixedPrice)}` : `${money(r.amountOff)} off`;
/** A real dish or combo that the rule changes; null when there is none. */
export function happyExample(d: HappyDraft, p: Pick<Promotions, 'dishes' | 'comboNames'>): { name: string; price: number } | null {
  if (d.scope === 'COMBO') return p.comboNames.find((c) => c.id === d.comboId) ?? null;
  return p.dishes.find((i) => i.price > 0 && (d.scope === 'RESTAURANT' || (d.scope === 'CATEGORY' ? i.categoryId === d.categoryId : i.id === d.menuItemId))) ?? null;
}
/** The price rule is the same for every scope and hour, so the preview asks for one that always applies. */
export function happyPreview(d: HappyDraft, price: number) {
  const { discountType, percentOff, fixedPrice, amountOff, minPrice } = happyBody(d);
  return { draft: { scope: 'RESTAURANT', discountType, percentOff, fixedPrice, amountOff, minPrice }, sampleItemPrice: price };
}

// ── Goes well with ──────────────────────────────────────────────────────────
export const KINDS: { id: Kind; label: string }[] = [
  { id: 'frequently_together', label: 'Often ordered together' }, { id: 'complete_meal', label: 'Complete your meal' }, { id: 'add_drink', label: 'Add a drink' },
  { id: 'add_dessert', label: 'Add a dessert' }, { id: 'add_side', label: 'Add a side' },
];
/** By dish, then by group in a fixed order, then by place. */
export function pairGroups(pairs: CrossSell[], dishes: Dish[], search: string) {
  const q = search.trim().toLowerCase();
  const byId = new Map(dishes.map((d) => [d.id, d]));
  const place = (k: string) => { const i = KINDS.findIndex((x) => x.id === k); return i < 0 ? KINDS.length : i; };
  return [...new Set(pairs.map((p) => p.parentItemId))].flatMap((id) => {
    const parent = byId.get(id);
    const rows = pairs.filter((p) => p.parentItemId === id).map((p) => ({ ...p, dish: byId.get(p.suggestedItemId) })).sort((a, b) => place(a.kind) - place(b.kind) || a.sortOrder - b.sortOrder);
    return parent && (!q || [parent, ...rows.map((r) => r.dish)].some((d) => d?.name.toLowerCase().includes(q))) ? [{ parent, rows }] : [];
  });
}

// ── Combos ──────────────────────────────────────────────────────────────────
export const comboDraft = (c?: Combo) => ({
  name: c?.name ?? '', slug: c?.slug ?? '', description: c?.description ?? '', price: typed(c?.price), imageUrl: c?.imageUrl ?? '',
  isAvailable: c?.isAvailable ?? true, sortOrder: String(c?.sortOrder ?? 0), items: c?.items ?? [],
});
export type ComboDraft = ReturnType<typeof comboDraft>;
export const comboBody = (d: ComboDraft) => ({
  name: d.name.trim(), slug: d.slug.trim(), description: d.description.trim() || null, price: sum(d.price), imageUrl: d.imageUrl || null, isAvailable: d.isAvailable, sortOrder: min(d.sortOrder, 0), items: d.items,
});
export function comboWrong(d: ComboDraft): Wrong {
  const out: Wrong = {};
  if (!d.name.trim()) out.name = 'Enter a name.';
  if (d.items.length < 2) out.items = 'Choose at least two different dishes.';
  if (!sum(d.price)) out.price = 'Enter a price above ₹0.';
  return out;
}
