/**
 * Offer engine — eligibility resolution + reward computation.
 *
 * Public surface (used by both the cart preview API and `createOrder`):
 *
 *   evaluateOffer(offer, ctx)
 *     → Returns { eligible: true, amountOff, breakdown } | { eligible: false, reason }
 *     Pure: no DB calls, no I/O. Caller supplies the customer context.
 *
 *   pickBestOffers(offers, ctx)
 *     → Filters to eligible, ranks by (priority DESC, amountOff DESC), and
 *       returns the best non-stackable winner OR the best stackable bundle.
 *
 *   loadAndApplyOffers(ctx, opts)
 *     → DB-aware wrapper for callers that only have a cart + customerId.
 *       Reads candidate offers, computes customer order count, runs the
 *       evaluator, and returns the same shape as `pickBestOffers`.
 *
 *   loadOfferByCode(code, ctx)
 *     → Look up a specific coupon-code offer and evaluate it. Used by the
 *       "I have a code" cart input.
 *
 *   recordRedemption(tx, offer, orderId, userId, amountOff, breakdown, channel)
 *     → Writes an OfferRedemption row and increments usedCount in a single
 *       transaction-friendly helper.
 *
 * Design rules:
 *   - The pricing layer keeps its existing legacy-Coupon path intact. Offers
 *     are layered on top so old promos still work and tests don't break.
 *   - Reward math is deterministic and rounded to 2dp via `clampTwo`.
 *   - Per-customer caps require knowing the customer's prior redemption count
 *     for this specific offer. The DB-aware wrapper fetches it efficiently;
 *     the pure evaluator just consumes the number you give it.
 *   - All money values are JS numbers throughout — Decimal columns are
 *     converted at the boundary.
 *
 * Note on terminology:
 *   - "Cart line" = an item the customer wants to order (one row per item)
 *   - "Eligible" = passes all gating rules
 *   - "Reward" = the ₹ amount actually discounted (after caps)
 */
import { createHmac } from 'node:crypto';
import type { OfferType, ChannelScope, OrderStatus, Prisma } from '@prisma/client';
import { clampTwo } from '@/lib/utils';
import { prisma } from './db';
import { istClock } from '@/lib/ist-time';
import { toIndianMobileE164 } from './phone';
import { FIRST_ORDER_COUPON } from './coupons';

/** A challenge reward belongs to the customer who earned it; every other offer is open to all. */
const openTo = (customerId: string | null): Prisma.OfferWhereInput => ({
  OR: [{ challengeReward: { is: null } }, ...(customerId ? [{ challengeReward: { is: { userId: customerId } } }] : [])]
});

/**
 * Does a coupon with this code exist ANYWHERE (any restaurant)? Used to give a
 * precise "valid at a different restaurant" message instead of a flat "invalid"
 * when a customer pastes a code that doesn't belong to their cart's restaurant.
 */
export async function couponCodeExistsElsewhere(code: string, customerId: string | null): Promise<boolean> {
  const trimmed = code.trim();
  if (!trimmed) return false;
  const now = new Date();
  const running = { code: { equals: trimmed, mode: 'insensitive' as const }, isActive: true, validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] };
  const [offer, coupon] = await Promise.all([
    prisma.offer.findFirst({ where: { ...running, AND: [openTo(customerId)] }, select: { id: true } }),
    prisma.coupon.findFirst({ where: running, select: { id: true } })
  ]);
  return !!offer || !!coupon;
}

// ── First order ───────────────────────────────────────────────────────────

/** Orders that never happened: they do not make the next one a second order. */
export const NOT_ORDERED: OrderStatus[] = ['CANCELLED', 'PAYMENT_FAILED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN'];

/** Keyed: without the server's secret nobody can find the phone by hashing every number. A new secret forgets old phones. */
export function orderedPhoneHash(phone: string): string {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!secret) throw new Error('NEXTAUTH_SECRET is required');
  return createHmac('sha256', secret).update(`flavrly:ordered-phone:v1.${toIndianMobileE164(phone) ?? phone}`).digest('hex');
}

/** Has this person ordered before, on this account or on an earlier one with the same phone? */
export async function firstOrderUsed(db: Prisma.TransactionClient, userId: string, exceptOrderId?: string): Promise<boolean> {
  const earlier = await db.order.count({
    where: {
      customerId: userId,
      isTest: false,
      source: 'ONLINE', // an order a restaurant took by phone must not use up what the person gets when they sign up
      ...(exceptOrderId ? { id: { not: exceptOrderId } } : {}),
      OR: [
        { status: { notIn: NOT_ORDERED } },
        // A failed payment can still be retried, so a first-order discount it holds stays used until it is cancelled.
        { status: 'PAYMENT_FAILED', offerRedemptions: { some: { offer: { type: 'FIRST_ORDER' } } } },
        { status: 'PAYMENT_FAILED', couponRedemption: { is: { coupon: { description: { startsWith: FIRST_ORDER_COUPON } } } } }
      ]
    }
  });
  if (earlier > 0) return true;
  const user = await db.user.findUnique({ where: { id: userId }, select: { phone: true } });
  return !!user?.phone && !!(await db.orderedPhone.findUnique({ where: { phoneHash: orderedPhoneHash(user.phone) } }));
}

/** Before a phone leaves an account (deleted or changed): remember, as a hash only, that it has ordered. */
export async function rememberOrderedPhone(db: Prisma.TransactionClient, userId: string, phone: string | null): Promise<void> {
  if (!phone || !(await firstOrderUsed(db, userId))) return;
  await db.orderedPhone.createMany({ data: [{ phoneHash: orderedPhoneHash(phone) }], skipDuplicates: true });
}

/**
 * One order at a time per customer until commit, so what is counted next includes every other order.
 * NO KEY UPDATE, because the new order row already holds a key-share lock on its customer.
 */
export async function lockCustomer(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
}

/** Inside the order transaction, after lockCustomer: refuse a first-order discount on a later order. */
export async function assertFirstOrder(tx: Prisma.TransactionClient, userId: string, orderId: string): Promise<void> {
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { phone: true, suspendedReason: true } });
  // The account was deleted while this order was being placed; its phone can register again.
  const deleted = !user.phone && user.suspendedReason === ACCOUNT_DELETED_REASON;
  if (deleted || (await firstOrderUsed(tx, userId, orderId))) throw new Error('This first-order offer is only for your first order.');
}

/** Marks a customer account deleted by its owner. */
export const ACCOUNT_DELETED_REASON = 'Account deleted at user request';

// ── Public types ──────────────────────────────────────────────────────────

export interface OfferCartLine {
  menuItemId: string;
  categoryId?: string | null;
  unitPrice: number;
  quantity: number;
  /** Optional name for breakdown logs */
  name?: string;
  /** A combo: counts for whole-menu offers, never as a dish of a buy-get offer. `menuItemId` is then "combo:<id>". */
  isCombo?: boolean;
}

/** Offers any visitor may see: running now, of an open restaurant, and not one customer's challenge reward. */
export const publicOfferWhere = (now: Date) => ({
  challengeReward: { is: null },
  isActive: true,
  validFrom: { lte: now },
  OR: [{ validTo: null }, { validTo: { gt: now } }],
  AND: [{ OR: [{ restaurantId: null }, { restaurant: { status: 'ACTIVE' as const } }] }]
});

export interface OfferContext {
  cart: OfferCartLine[];
  subtotal: number;
  /** Channel the order is being placed on. */
  channel: 'ONLINE' | 'DINE_IN';
  /** Fulfillment type of the order (delivery/pickup/dine-in). When provided and
   *  an offer sets `fulfillmentScope`, the offer only fires for matching types.
   *  Left null on the storefront carousel preview (so promos still display). */
  fulfillmentType?: 'DELIVERY' | 'PICKUP' | 'DINE_IN' | null;
  /** What delivery costs on this order (0 = nothing to waive): the worth of a free-delivery reward. */
  deliveryFee?: number;
  /** Already-resolved branchId of the cart's branch (offers can scope here). */
  branchId: string | null;
  restaurantId: string | null;
  /** Number of *completed* prior orders for this customer (used by FIRST_ORDER + REPEAT_CUSTOMER). */
  customerOrderCount: number;
  /** firstOrderUsed(): true also when an earlier account with this phone ordered. */
  firstOrderUsed?: boolean;
  /** Number of times this specific customer has previously redeemed THIS offer. */
  customerRedemptionsForOffer?: number;
  /** Phone order: only offers anyone can have, none that depend on who the caller is. */
  generalOnly?: boolean;
  /** A phone order being replaced: its own use of an offer does not count against the caller. */
  exceptOrderId?: string;
  /** UTC now — injected for test determinism. */
  now?: Date;
}

export interface OfferEvalSuccess {
  eligible: true;
  amountOff: number;
  /** Which items get a free/discounted portion. Empty for non-item-targeted offers. */
  affectedItemIds: string[];
  breakdown: Record<string, unknown>;
}
export interface OfferEvalFailure {
  eligible: false;
  reason: string;
}
export type OfferEvalResult = OfferEvalSuccess | OfferEvalFailure;

/** Loose Offer shape that matches what prisma.offer.findMany() returns. We
 *  avoid importing the full generated type so the same helper is callable
 *  from unit tests with a hand-rolled fixture. */
export interface OfferRow {
  id: string;
  name: string;
  type: OfferType;
  code: string | null;
  percentOff: number | null;
  flatOff: any;
  maxDiscount: any;
  minOrderAmount: any;
  rewardConfig: any;
  restaurantId: string | null;
  branchId: string | null;
  appliesToCategories?: { categoryId: string }[];
  appliesToItems?: { menuItemId: string }[];
  issuedChannel: ChannelScope;
  redeemChannel: ChannelScope;
  minCustomerOrders: number;
  validFrom: Date | string;
  validTo: Date | string | null;
  usageLimit: number | null;
  usedCount: number;
  perUserLimit: number;
  isActive: boolean;
  priority: number;
  autoApply: boolean;
  stackable: boolean;
  /** Fulfillment targeting — empty/undefined ⇒ all types. */
  fulfillmentScope?: ('DELIVERY' | 'PICKUP' | 'DINE_IN')[] | null;
  /** Recurring day/time windows — empty/undefined ⇒ active any time in validity. */
  schedules?: { dayOfWeek: number; startMin: number; endMin: number }[] | null;
}

/** Mark task #345 BOGO config shape (stored in Offer.rewardConfig JSON). */
export interface BogoConfig {
  buyQty?: number;
  getQty?: number;
  buyScope?: 'ALL' | 'CATEGORY' | 'ITEMS';
  buyCategoryIds?: string[];
  buyItemIds?: string[];
  getScope?: 'ALL' | 'CATEGORY' | 'ITEMS';
  getCategoryIds?: string[];
  getItemIds?: string[];
  /** Discount applied to each qualifying "get" unit. */
  getDiscountType?: 'PERCENT' | 'FIXED' | 'FIXED_PRICE';
  getDiscountValue?: number; // pct 1..100 | ₹ off per unit | ₹ fixed price
  /** Which get-units to discount when more qualify than free slots. */
  getItemSelect?: 'LOWER' | 'HIGHER' | 'SAME';
  // ── Legacy single-item shape (still honoured) ──
  buyItemId?: string;
  getItemId?: string;
  getDiscountPct?: number;
}

// ── Helpers ───────────────────────────────────────────────────────────────

function num(v: any, fallback = 0): number {
  if (v == null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function ok(amountOff: number, affectedItemIds: string[], breakdown: Record<string, unknown>): OfferEvalSuccess {
  return { eligible: true, amountOff: clampTwo(Math.max(0, amountOff)), affectedItemIds, breakdown };
}
function no(reason: string): OfferEvalFailure {
  return { eligible: false, reason };
}

/**
 * Are the items in `cart` allowed by this offer's scope? An offer with no
 * category/item scopes is unrestricted (works against the whole cart). When
 * scopes are set, only matching lines count toward the offer.
 *
 * Returns the qualifying subset and its subtotal so callers can compute a
 * scope-restricted reward (e.g. "20% off desserts" only discounts dessert
 * lines).
 */
function scopedLines(offer: OfferRow, cart: OfferCartLine[]): { lines: OfferCartLine[]; subtotal: number } {
  const cats = new Set((offer.appliesToCategories ?? []).map((c) => c.categoryId));
  const items = new Set((offer.appliesToItems ?? []).map((i) => i.menuItemId));
  if (cats.size === 0 && items.size === 0) {
    return { lines: cart, subtotal: cart.reduce((s, l) => s + l.unitPrice * l.quantity, 0) };
  }
  const filtered = cart.filter((l) => items.has(l.menuItemId) || (l.categoryId && cats.has(l.categoryId)));
  return { lines: filtered, subtotal: filtered.reduce((s, l) => s + l.unitPrice * l.quantity, 0) };
}

// ── BOGO (Buy-X-Get-Y) computation ──────────────────────────────────────────

type BogoScope = 'ALL' | 'CATEGORY' | 'ITEMS';

function bogoMatch(line: { menuItemId: string; categoryId?: string | null }, scope: BogoScope, catIds: Set<string>, itemIds: Set<string>): boolean {
  if (scope === 'ALL') return true;
  if (scope === 'ITEMS') return itemIds.has(line.menuItemId);
  return Boolean(line.categoryId && catIds.has(line.categoryId)); // CATEGORY
}

interface BogoUnit { menuItemId: string; price: number; buy: boolean }

/**
 * The units that get the discount. Each group of `getQty` of them (the last group may be smaller) needs
 * `buyQty` other units that match the buy rule; `buyOnly` counts those that cannot be discounted themselves.
 */
function discountedUnits(get: BogoUnit[], buyOnly: number, buyQty: number, getQty: number, priciestFirst: boolean): BogoUnit[] {
  const both = get.filter((u) => u.buy).length;
  /** How many units of the buy list may be given away when `count` units are discounted. */
  const spare = (count: number) => buyOnly + both - buyQty * Math.ceil(count / getQty);
  let count = get.length;
  while (count > 0 && spare(count) < Math.max(0, count - (get.length - both))) count--;
  const chosen: BogoUnit[] = [];
  let left = spare(count);
  for (const u of [...get].sort((a, b) => (priciestFirst ? b.price - a.price : a.price - b.price))) {
    if (chosen.length === count) break;
    if (u.buy && left-- <= 0) continue;
    chosen.push(u);
  }
  return chosen;
}

/**
 * Full Buy-X-Get-Y resolver supporting:
 *  - buy/get targeting by ALL, CATEGORY, or specific ITEMS
 *  - buyQty / getQty (e.g. BUY 2 GET 2)
 *  - get discount as PERCENT (1..100, default 100 = free), FIXED (₹ off per
 *    unit) or FIXED_PRICE (unit now costs ₹X)
 *  - getItemSelect = LOWER (cheapest qualifying get-units, the standard BOGO),
 *    HIGHER (priciest), or SAME (the discounted unit is the dish that was bought)
 *  - every unit in the cart is used once, either as bought or as discounted, so
 *    the two lists may overlap in any way (see `discountedUnits`).
 * Legacy single-item config { buyItemId, getItemId, getDiscountPct } still works.
 */
function computeBogo(cfgRaw: any, cart: OfferCartLine[], maxCap: number): OfferEvalResult {
  const cfg = (cfgRaw ?? {}) as BogoConfig;

  // Normalise legacy single-item config into the scope-based shape.
  const buyScope = (cfg.buyScope ?? (cfg.buyItemId ? 'ITEMS' : 'ALL')) as BogoScope;
  const getScope = (cfg.getScope ?? (cfg.getItemId ? 'ITEMS' : buyScope)) as BogoScope;
  const buyItemIds = new Set<string>(cfg.buyItemIds ?? (cfg.buyItemId ? [cfg.buyItemId] : []));
  const getItemIds = new Set<string>(cfg.getItemIds ?? (cfg.getItemId ? [cfg.getItemId] : []));
  const buyCatIds = new Set<string>(cfg.buyCategoryIds ?? []);
  const getCatIds = new Set<string>(cfg.getCategoryIds ?? []);

  const buyQty = Math.max(1, Math.floor(Number(cfg.buyQty ?? 1)));
  const getQty = Math.max(1, Math.floor(Number(cfg.getQty ?? 1)));
  const discType = (cfg.getDiscountType ?? 'PERCENT') as 'PERCENT' | 'FIXED' | 'FIXED_PRICE';
  const rawVal = Number(cfg.getDiscountValue ?? cfg.getDiscountPct ?? (discType === 'PERCENT' ? 100 : 0));
  const select = (cfg.getItemSelect ?? 'LOWER') as 'LOWER' | 'HIGHER' | 'SAME';

  // Validation per discount type.
  if (discType === 'PERCENT' && (rawVal <= 0 || rawVal > 100)) return no('BOGO percent must be 1–100');
  if ((discType === 'FIXED' || discType === 'FIXED_PRICE') && rawVal < 0) return no('BOGO amount misconfigured');
  if (buyScope === 'ITEMS' && buyItemIds.size === 0) return no('BOGO buy items not set');
  if (getScope === 'ITEMS' && getItemIds.size === 0) return no('BOGO get items not set');
  if (buyScope === 'CATEGORY' && buyCatIds.size === 0) return no('BOGO buy category not set');
  if (getScope === 'CATEGORY' && getCatIds.size === 0) return no('BOGO get category not set');

  // Expand the cart into single units. Only dishes count, not combos.
  const dishes = cart.filter((l) => !l.isCombo);
  const buys = (l: OfferCartLine) => bogoMatch(l, buyScope, buyCatIds, buyItemIds);
  if (!dishes.some(buys)) return no(`add ${buyQty} qualifying item(s) to unlock this deal`);
  // SAME: every dish is a deal of its own.
  const groups = new Map<string, { get: BogoUnit[]; buyOnly: number }>();
  for (const l of dishes) {
    const key = select === 'SAME' ? l.menuItemId : '';
    const g = groups.get(key) ?? { get: [], buyOnly: 0 };
    groups.set(key, g);
    const buy = buys(l);
    if (bogoMatch(l, getScope, getCatIds, getItemIds)) for (let i = 0; i < l.quantity; i++) g.get.push({ menuItemId: l.menuItemId, price: l.unitPrice, buy });
    else if (buy) g.buyOnly += l.quantity;
  }
  const chosen = [...groups.values()].flatMap((g) => discountedUnits(g.get, g.buyOnly, buyQty, getQty, select === 'HIGHER'));
  if (chosen.length === 0) return no(`add more qualifying items to claim the deal`);

  const perUnit = (price: number) =>
    discType === 'PERCENT' ? price * (rawVal / 100)
    : discType === 'FIXED' ? Math.min(price, rawVal)
    : /* FIXED_PRICE */ Math.max(0, price - rawVal);

  const raw = chosen.reduce((s, u) => s + perUnit(u.price), 0);
  const amt = Math.min(raw, maxCap);
  const affected = Array.from(new Set(chosen.map((u) => u.menuItemId)));
  return ok(amt, affected, {
    type: 'BUY_X_GET_Y',
    buyScope, getScope, buyQty, getQty, getDiscountType: discType, getDiscountValue: rawVal, getItemSelect: select,
    discountedUnits: chosen.length, raw
  });
}

// ── Gating ────────────────────────────────────────────────────────────────

function checkGates(offer: OfferRow, ctx: OfferContext): OfferEvalFailure | null {
  if (!offer.isActive) return no('offer is inactive');
  const now = ctx.now ?? new Date();
  const from = new Date(offer.validFrom);
  if (now < from) return no('offer has not started yet');
  if (offer.validTo && now > new Date(offer.validTo)) return no('offer has expired');

  if (offer.usageLimit != null && offer.usedCount >= offer.usageLimit) return no('offer usage limit reached');
  if ((ctx.customerRedemptionsForOffer ?? 0) >= offer.perUserLimit) return no('per-customer limit reached');

  // Channel checks: redeemChannel constrains where the offer can be used.
  if (offer.redeemChannel !== 'ANY' && offer.redeemChannel !== ctx.channel) {
    return no(`offer is only redeemable on ${offer.redeemChannel}`);
  }

  // Restaurant/branch scope
  if (offer.restaurantId && ctx.restaurantId !== offer.restaurantId) return no('offer is for a different restaurant');
  if (offer.branchId && ctx.branchId !== offer.branchId) return no('offer is for a different branch');

  // Fulfillment targeting (delivery/pickup/dine-in). Only gates when the offer
  // restricts AND the caller supplied a fulfillment type (storefront preview
  // leaves it null so promos still display).
  const fScope = offer.fulfillmentScope ?? [];
  if (fScope.length > 0 && ctx.fulfillmentType && !fScope.includes(ctx.fulfillmentType)) {
    return no(`offer is only valid for ${fScope.join(' / ').toLowerCase()} orders`);
  }

  // Recurring day/time windows. No schedule rows ⇒ always in-window. Otherwise
  // "now" must fall inside one of the windows for the matching weekday.
  const schedules = offer.schedules ?? [];
  if (schedules.length > 0) {
    const { dayOfWeek: dow, minutes: mins } = istClock(now); // P1-14: IST wall-clock, 0..6 Sun..Sat
    const inWindow = schedules.some(
      (s) => s.dayOfWeek === dow && mins >= s.startMin && mins < s.endMin
    );
    if (!inWindow) return no('offer is outside its active hours');
  }

  // Min order amount (gate on whole cart subtotal — even if scope is partial)
  const minOrder = num(offer.minOrderAmount, 0);
  if (minOrder > 0 && ctx.subtotal < minOrder) return no(`cart subtotal must be at least ₹${minOrder}`);

  // Customer lifecycle gates
  if (offer.type === 'FIRST_ORDER' && (ctx.customerOrderCount > 0 || ctx.firstOrderUsed)) return no('first-order offer — customer already ordered');
  if (offer.type === 'REPEAT_CUSTOMER' && ctx.customerOrderCount < (offer.minCustomerOrders || 1)) {
    return no(`offer requires at least ${offer.minCustomerOrders || 1} prior order(s)`);
  }
  if (offer.type === 'DINE_IN_TO_ONLINE' && ctx.channel !== 'ONLINE') return no('redeem online only');
  if (offer.type === 'ONLINE_TO_DINE_IN' && ctx.channel !== 'DINE_IN') return no('redeem in-restaurant only');

  return null;
}

// ── Per-type evaluators ───────────────────────────────────────────────────

/**
 * Compute the discount this offer would apply to the supplied cart, assuming
 * gating already passed (the caller invokes `checkGates` first).
 */
function evaluateReward(offer: OfferRow, ctx: OfferContext): OfferEvalResult {
  const cfg = offer.rewardConfig ?? {};
  const maxCap = num(offer.maxDiscount, Infinity);

  switch (offer.type) {
    case 'PERCENTAGE': {
      const { lines, subtotal } = scopedLines(offer, ctx.cart);
      if (subtotal <= 0) return no('no eligible items in cart');
      const pct = num(offer.percentOff, 0);
      if (pct <= 0) return no('offer has no percentage configured');
      const raw = subtotal * (pct / 100);
      const amt = Math.min(raw, maxCap, subtotal);
      return ok(amt, lines.map((l) => l.menuItemId), { type: 'PERCENTAGE', percentOff: pct, scopedSubtotal: subtotal, raw, capped: amt < raw });
    }

    case 'FIXED':
    case 'FIRST_ORDER':
    case 'REPEAT_CUSTOMER':
    case 'DINE_IN_TO_ONLINE':
    case 'ONLINE_TO_DINE_IN': {
      // Flat-off types — the lifecycle types reuse the same shape and just gate differently.
      // Allow either flatOff or percentOff with cap so admin can pick FIRST_ORDER + 20%.
      if (cfg.freeDelivery) {
        // The reward of a "Free delivery" challenge: pricing() waives the fee, the food price stays.
        if (ctx.fulfillmentType && ctx.fulfillmentType !== 'DELIVERY') return no('offer is only valid for delivery orders');
        const fee = ctx.deliveryFee ?? 0;
        return fee > 0 ? ok(fee, [], { type: 'FREE_DELIVERY' }) : no('delivery is already free for this order');
      }
      const { lines, subtotal } = scopedLines(offer, ctx.cart);
      if (subtotal <= 0) return no('no eligible items in cart');
      let raw = num(offer.flatOff, 0);
      if (raw === 0 && offer.percentOff) raw = subtotal * (num(offer.percentOff, 0) / 100);
      if (raw <= 0) return no('offer has no discount configured');
      const amt = Math.min(raw, maxCap, subtotal);
      return ok(amt, lines.map((l) => l.menuItemId), { type: offer.type, raw });
    }

    case 'BUY_X_GET_Y':
      // Full BOGO: category/item buy+get scopes, qty, %/₹/fixed-price discount,
      // lower/higher/same selection. Legacy single-item config still honoured.
      return computeBogo(cfg, ctx.cart, maxCap);

    case 'COMBO_DISCOUNT': {
      // cfg: { items: [{ id, qty }], comboPrice }
      // Customer must have ALL listed items at ≥ specified qty. Discount =
      // (sum of regular prices for the bundle) − comboPrice.
      const items: { id: string; qty: number }[] = Array.isArray(cfg.items) ? cfg.items : [];
      const comboPrice = num(cfg.comboPrice, 0);
      if (items.length === 0 || comboPrice <= 0) return no('combo discount misconfigured');

      // The same dish may be listed twice in the offer, and stand on several cart lines (sizes).
      const needed = new Map<string, number>();
      for (const i of items) needed.set(i.id, (needed.get(i.id) ?? 0) + Math.max(1, Math.floor(num(i.qty, 1))));
      let regularTotal = 0;
      for (const [id, qty] of needed) {
        let left = qty;
        for (const l of ctx.cart.filter((c) => c.menuItemId === id).sort((a, b) => a.unitPrice - b.unitPrice)) {
          const take = Math.min(left, l.quantity);
          regularTotal += l.unitPrice * take;
          left -= take;
        }
        if (left > 0) return no(`combo requires ${qty}× of each item`);
      }
      const raw = Math.max(0, regularTotal - comboPrice);
      const amt = Math.min(raw, maxCap);
      return ok(amt, items.map((i) => i.id), { type: 'COMBO_DISCOUNT', regularTotal, comboPrice, raw });
    }

    case 'FREE_ITEM_ABOVE': {
      // cfg: { itemId, threshold }
      const itemId = String(cfg.itemId ?? '');
      const threshold = num(cfg.threshold, 0);
      if (!itemId || threshold <= 0) return no('free-item offer misconfigured');
      const line = ctx.cart.find((l) => l.menuItemId === itemId);
      // The free unit does not count toward its own threshold.
      const paid = ctx.subtotal - (line?.unitPrice ?? 0);
      if (paid < threshold) return no(`add ₹${clampTwo(threshold - paid)} more to qualify`);
      if (!line) return no('add the gift item to your cart to claim');
      // Discount = price of ONE unit of the gift item.
      const amt = Math.min(line.unitPrice, maxCap);
      return ok(amt, [itemId], { type: 'FREE_ITEM_ABOVE', itemId, threshold, unitPrice: line.unitPrice });
    }

    default:
      return no(`unknown offer type ${offer.type}`);
  }
}

// ── Public API ────────────────────────────────────────────────────────────

export function evaluateOffer(offer: OfferRow, ctx: OfferContext): OfferEvalResult {
  const gate = checkGates(offer, ctx);
  if (gate) return gate;
  return evaluateReward(offer, ctx);
}

/**
 * Rank a set of offers and pick the best winning combination for the cart.
 *
 * Non-stackable wins:    one offer, highest priority, then highest amountOff.
 * Stackable wins:        sum of all stackable offers. Falls back to the
 *                        best non-stackable if the bundle is worth less.
 */
export interface PickResult {
  winners: { offer: OfferRow; result: OfferEvalSuccess }[];
  totalAmountOff: number;
  /** All eligibility outcomes, so the UI can show "why not?" messages. */
  evaluations: { offer: OfferRow; result: OfferEvalResult }[];
}

export function pickBestOffers(offers: OfferRow[], ctx: OfferContext): PickResult {
  const evaluations = offers.map((offer) => ({ offer, result: evaluateOffer(offer, ctx) }));
  const eligible = evaluations.filter((e) => e.result.eligible) as { offer: OfferRow; result: OfferEvalSuccess }[];

  if (eligible.length === 0) return { winners: [], totalAmountOff: 0, evaluations };

  // Sort by priority desc, then amountOff desc.
  eligible.sort((a, b) => (b.offer.priority - a.offer.priority) || (b.result.amountOff - a.result.amountOff));

  const bestSingle = eligible[0];

  // All stackable offers add up, the same as a typed code on top of them (chooseDiscounts).
  // pricing() keeps the sum within the food value.
  const stackBundle = eligible.filter((e) => e.offer.stackable);
  const stackTotal = clampTwo(stackBundle.reduce((s, e) => s + e.result.amountOff, 0));

  if (stackTotal > bestSingle.result.amountOff && stackBundle.length > 1) {
    return { winners: stackBundle, totalAmountOff: stackTotal, evaluations };
  }
  return { winners: [bestSingle], totalAmountOff: bestSingle.result.amountOff, evaluations };
}

/**
 * DB-aware wrapper. Loads candidate offers (active, in-window, scoped to the
 * cart's restaurant/branch or platform-wide), counts the customer's prior
 * redemptions per offer in a single grouped query, evaluates them, and picks
 * the winning combination.
 *
 *  opts.code      → if supplied, ONLY this code is considered (manual entry)
 *  opts.autoOnly  → consider only autoApply=true offers (for cart preview)
 *  opts.includeAll → include code-only + autoApply offers (full list endpoint)
 */
export interface LoadAndApplyOpts {
  code?: string;
  autoOnly?: boolean;
  includeAll?: boolean;
}

export async function loadAndApplyOffers(
  ctx: Omit<OfferContext, 'customerOrderCount' | 'customerRedemptionsForOffer'> & { customerId: string | null },
  opts: LoadAndApplyOpts = {}
): Promise<PickResult & { customerOrderCount: number }> {
  const now = ctx.now ?? new Date();

  // 1. Customer lifecycle: count completed prior orders so FIRST_ORDER and
  //    REPEAT_CUSTOMER gates can be evaluated.
  let customerOrderCount = 0;
  if (ctx.customerId) {
    customerOrderCount = await prisma.order.count({
      where: {
        customerId: ctx.customerId,
        isTest: false,
        source: 'ONLINE',
        status: { notIn: NOT_ORDERED }
      }
    });
  }

  // 2. Candidate offers: active, in-window, scoped to this restaurant or platform-wide.
  const whereScope: any = {
    isActive: true,
    validFrom: { lte: now },
    OR: [{ validTo: null }, { validTo: { gt: now } }],
    AND: [
      { OR: [{ restaurantId: null }, { restaurantId: ctx.restaurantId ?? undefined }] },
      { OR: [{ branchId: null }, { branchId: ctx.branchId ?? undefined }] },
      openTo(ctx.generalOnly ? null : ctx.customerId)
    ]
  };
  if (ctx.generalOnly) whereScope.type = { notIn: ['FIRST_ORDER', 'REPEAT_CUSTOMER'] };
  if (opts.code) whereScope.code = opts.code;
  else if (opts.autoOnly) whereScope.autoApply = true;
  else if (!opts.includeAll) whereScope.OR = [{ autoApply: true }, { code: { not: null } }];

  const offers = await prisma.offer.findMany({
    where: whereScope,
    include: { appliesToCategories: true, appliesToItems: true, schedules: true },
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }]
  });

  // 3. Per-customer redemption counts (so perUserLimit gates correctly).
  let redemptionsByOffer = new Map<string, number>();
  if (ctx.customerId && offers.length > 0) {
    const rows = await prisma.offerRedemption.groupBy({
      by: ['offerId'],
      where: { userId: ctx.customerId, offerId: { in: offers.map((o) => o.id) }, ...(ctx.exceptOrderId ? { orderId: { not: ctx.exceptOrderId } } : {}) },
      _count: { offerId: true }
    });
    redemptionsByOffer = new Map(rows.map((r) => [r.offerId, r._count.offerId]));
  }

  // 4. Evaluate each offer with the enriched context.
  const enriched = offers.map((o) => ({ ...o, customerOrderCount }));
  const evalCtx: OfferContext = {
    cart: ctx.cart,
    subtotal: ctx.subtotal,
    channel: ctx.channel,
    fulfillmentType: ctx.fulfillmentType ?? null,
    deliveryFee: ctx.deliveryFee,
    branchId: ctx.branchId,
    restaurantId: ctx.restaurantId,
    customerOrderCount,
    firstOrderUsed: !!ctx.customerId && offers.some((o) => o.type === 'FIRST_ORDER') && (await firstOrderUsed(prisma, ctx.customerId)),
    customerRedemptionsForOffer: 0, // applied per offer below
    now
  };
  // Offers this customer has used up are out BEFORE picking, so a used-up best offer cannot hide the next best,
  // and they are listed as used up.
  const usedUp = (o: { id: string; perUserLimit: number }) => (redemptionsByOffer.get(o.id) ?? 0) >= o.perUserLimit;
  const { winners, totalAmountOff, evaluations } = pickBestOffers(enriched.filter((o) => !usedUp(o)) as unknown as OfferRow[], evalCtx);
  const annotatedEvals = [
    ...evaluations,
    ...enriched.filter(usedUp).map((offer) => ({ offer: offer as unknown as OfferRow, result: no('per-customer limit reached') }))
  ].map((e) => ({ ...e, customerRedemptions: redemptionsByOffer.get(e.offer.id) ?? 0 }));

  return {
    winners,
    totalAmountOff,
    evaluations: annotatedEvals as any,
    customerOrderCount
  };
}

/** The offer fields a customer may see: no usage counts, staff ids or campaign links. */
export const customerOffer = (o: OfferRow) => {
  const { id, name, description, type, code, percentOff, flatOff, minOrderAmount, autoApply } = o as OfferRow & { description?: string | null };
  return { id, name, description, type, code, percentOff, flatOff, minOrderAmount, autoApply };
};

/**
 * Look up an offer by user-typed code. Returns the eligibility result (so the
 * cart UI can surface "expired" / "min order ₹500" feedback) instead of just
 * silently failing.
 */
export async function loadOfferByCode(code: string, ctx: Omit<OfferContext, 'customerOrderCount' | 'customerRedemptionsForOffer'> & { customerId: string | null }) {
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return null;
  const r = await loadAndApplyOffers(ctx, { code: trimmed });
  // With code: ONLY one offer in `offers`. If it's eligible, returns one
  // winner; otherwise the evaluation tells us why.
  return {
    winner: r.winners[0] ?? null,
    evaluation: r.evaluations[0] ?? null,
    customerOrderCount: r.customerOrderCount
  };
}

/**
 * Write redemption rows + increment usedCount on the offer atomically. Call
 * inside the same `prisma.$transaction` as the order creation.
 */
export async function recordRedemption(
  tx: any,
  offerId: string,
  orderId: string,
  userId: string,
  amountOff: number,
  breakdown: Record<string, unknown> | null,
  channel: 'ONLINE' | 'DINE_IN'
) {
  // P1-9: the eligibility read (per-customer count, first-order count) happened outside this
  // transaction, so concurrent checkouts by one customer could all pass it. Serialise on the Offer
  // row, then recount with everything committed before the lock was granted.
  await lockCustomer(tx, userId);
  const locked = await tx.$queryRaw<{ type: string; perUserLimit: number }[]>`
    SELECT "type"::text AS "type", "perUserLimit" FROM "Offer" WHERE "id" = ${offerId} FOR UPDATE`;
  const row = locked[0];
  if (!row) throw new Error('This offer is no longer available.');
  const prior = await tx.offerRedemption.count({ where: { offerId, userId } });
  if (prior >= row.perUserLimit) throw new Error('You have already used this offer the maximum number of times.');
  if (row.type === 'FIRST_ORDER') await assertFirstOrder(tx, userId, orderId);
  await tx.offerRedemption.create({
    data: { offerId, orderId, userId, amountOff: amountOff as any, breakdown: breakdown ?? undefined, channel }
  });
  // H18: increment usedCount atomically with the limit check (the checkGates read
  // happened outside this transaction). Only bump while still under the limit; if
  // the offer is exhausted concurrently, abort so the usage cap holds.
  const bumped = await tx.$executeRaw`
    UPDATE "Offer" SET "usedCount" = "usedCount" + 1
    WHERE "id" = ${offerId}
      AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")`;
  if (bumped === 0) {
    throw new Error('This offer has reached its usage limit.');
  }
}
