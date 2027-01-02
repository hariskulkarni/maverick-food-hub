/** The price preview of a cart. It mirrors placeOrder, so the total shown is the total charged. */
import { hasMapPosition } from '@/lib/geo/place';
import { prisma } from '@/server/db';
import { pricing } from '@/server/pricing';
import { firstOrderUsed } from '@/server/offers';
import { countOrders, couponAmounts, resolveDiscounts } from '@/server/discounts';
import { customerBranches } from '@/server/customer-branch';
import { resolveDeliveryTerms } from '@/server/delivery/placement';
import { PIN_REQUIRED, radiusRefusal } from '@/server/checkout-rules';
import { inTestMode } from '@/server/payments/mode';
import { resolveLineSelections } from '@/server/menu-selections';
import { loadRulesForRestaurant, priceForItem, priceForCombo } from '@/server/happy-hours';
import { clampTwo } from '@/lib/utils';
import { WALLET_MAX_PER_ORDER } from '@/lib/checkout-helpers';
import { LOYALTY_MAX_REDEEM_PER_ORDER } from '@/lib/loyalty';
import { previewSignupBonusForUser } from '@/server/signup-bonus';
import { isComboOrderable, notServedMessage, servedAtTime, servingTime } from '@/server/category-availability';
import { FIRST_ORDER_COUPON, isFirstOrderCoupon, isLegacyCouponUsable, ordersNeeded } from '@/server/coupons';

export interface QuoteInput {
  branchId: string;
  items: { menuItemId?: string; comboId?: string; quantity: number; selectedVariantId?: string | null; selectedModifierOptionIds?: string[] }[];
  fulfillmentType?: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  couponCode?: string;
  /** With no code entered: use the best coupon the restaurant marked to apply by itself, and return its code as `autoCoupon`. */
  autoCoupon?: boolean;
  /** Also return every offer of the restaurant with its verdict, as the cart lists them. */
  listOffers?: boolean;
  walletApply?: number;
  loyaltyApply?: number;
  /** Whose offers and signup bonus count. Null for a visitor. */
  customerId: string | null;
  /** Already checked to belong to that customer. */
  address: { latitude: number | null; longitude: number | null; postalCode?: string | null } | null;
  /** Priced as placeOrder prices a phone order: nothing personal. */
  phoneOrder?: boolean;
  /** The phone order this cart will replace. */
  exceptOrderId?: string;
  /** When the customer wants the food; the dishes must be served then. */
  scheduledFor?: string | null;
}

/**
 * The restaurant's own coupon with a "First order only" or "After N orders" rule that is worth most to this customer.
 * Only a code is chosen here: the browser sends it with the order, and placeOrder checks it like a typed one.
 */
async function bestAutoCoupon(customerId: string, restaurantId: string, subtotal: number): Promise<string | null> {
  const marked = await prisma.coupon.findMany({
    where: {
      isActive: true,
      branch: { restaurantId },
      OR: [{ description: { startsWith: FIRST_ORDER_COUPON } }, { description: { startsWith: '[AFTER:' } }]
    },
    include: { branch: { select: { restaurantId: true } }, _count: { select: { redemptions: { where: { userId: customerId } } } } },
    orderBy: { createdAt: 'asc' }
  });
  const usable = marked.filter((c) => isLegacyCouponUsable(c, { restaurantId }) && c._count.redemptions < c.perUserLimit);
  if (!usable.length) return null;
  const ordered = await countOrders(customerId);
  const isFirst = usable.some(isFirstOrderCoupon) && !(await firstOrderUsed(prisma, customerId));
  let best: { code: string; off: number } | null = null;
  for (const c of usable) {
    if (isFirstOrderCoupon(c) ? !isFirst : ordered < (ordersNeeded(c) ?? Infinity)) continue;
    const off = pricing({ lines: [{ unitPrice: subtotal, quantity: 1 }], taxRatePct: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0, coupon: couponAmounts(c) }).discountAmount;
    if (off > (best?.off ?? 0)) best = { code: c.code, off };
  }
  return best?.code ?? null;
}

/** `error`: a line cannot be ordered, so there is no total to show. `line` is its place in the cart. */
export async function quoteCart(body: QuoteInput) {
  const branch = await prisma.branch.findUniqueOrThrow({ where: { id: body.branchId } });
  const { customerId, address } = body;
  const testMode = await inTestMode();
  const fulfillmentType = body.fulfillmentType ?? 'DELIVERY';

  // Priced lines. Dishes carry id and category, so that offers for some dishes or categories can be worked out.
  const lines: { menuItemId?: string; comboId?: string; categoryId?: string | null; unitPrice: number; quantity: number }[] = [];
  // Line pricing MUST mirror placeOrder(): variant price replaces base, happy-hour
  // discounts the size-level price, modifier deltas are added AFTER happy hour.
  // The subtotal feeds resolveDeliveryTerms, so any drift here would make the
  // previewed zone fee / min-order differ from what placeOrder charges/enforces.
  const hhNow = new Date();
  const servedAt = servingTime(body.scheduledFor ? new Date(body.scheduledFor) : null, hhNow);
  const hhRules = await loadRulesForRestaurant(branch.restaurantId, hhNow);
  for (const [line, it] of body.items.entries()) {
    if (it.menuItemId) {
      const m = await prisma.menuItem.findFirst({
        where: { id: it.menuItemId, branchId: body.branchId },
        include: {
          category: { include: { availabilities: true } },
          availabilities: true,
          variants: { orderBy: { sortOrder: 'asc' } },
          modifierGroups: { orderBy: { sortOrder: 'asc' }, include: { options: { orderBy: { sortOrder: 'asc' } } } }
        }
      });
      if (!m || !m.isAvailable) {
        // placeOrder refuses this line; a preview that silently drops it would show a wrong total.
        return { error: m ? `Item not available: ${m.name}` : 'An item in your cart is no longer on this menu.', line };
      }
      // Staff see this next to the price instead (see price() in phone-orders).
      const served = servedAtTime(m, m.category, servedAt);
      if (!body.phoneOrder && !served.available) {
        // The menu lets a dish into the cart before its hours; checkout is where the time is chosen.
        const later = servedAt === hhNow && served.nextOpensAt && (await prisma.restaurant.findUniqueOrThrow({ where: { id: branch.restaurantId }, select: { scheduledOrdersEnabled: true } })).scheduledOrdersEnabled;
        return { error: later ? `${m.name} is not served right now. Choose a time when it is served at checkout.` : notServedMessage(m.name, servedAt, hhNow), line };
      }
      {
        let selections;
        try {
          selections = resolveLineSelections(
            m.name,
            m.variants.map((v) => ({ id: v.id, name: v.name, price: Number(v.price), isDefault: v.isDefault, isAvailable: v.isAvailable })),
            m.modifierGroups.map((g) => ({
              id: g.id,
              name: g.name,
              minSelect: g.minSelect,
              maxSelect: g.maxSelect,
              required: g.required,
              options: g.options.map((o) => ({ id: o.id, name: o.name, priceDelta: Number(o.priceDelta), isAvailable: o.isAvailable }))
            })),
            { selectedVariantId: it.selectedVariantId, selectedModifierOptionIds: it.selectedModifierOptionIds }
          );
        } catch (e) {
          return { error: e instanceof Error ? e.message : 'Invalid selection', line };
        }
        const lineBasePrice = selections.variant ? selections.variant.price : Number(m.price);
        if (lineBasePrice + selections.modifierDelta <= 0 || selections.variant?.price === 0) return { error: `${m.name} has no price yet, so it cannot be ordered.`, line };
        const priced = priceForItem({ id: m.id, categoryId: m.category.id, price: lineBasePrice }, hhRules, hhNow);
        const unitPrice = clampTwo(priced.effectivePrice + selections.modifierDelta);
        lines.push({ menuItemId: m.id, categoryId: m.category.id, unitPrice, quantity: it.quantity });
      }
    } else if (it.comboId) {
      // P2-15: branch-scoped like placeOrder (a combo id from another branch is not orderable here).
      const c = await prisma.combo.findFirst({ where: { id: it.comboId, branchId: body.branchId }, include: { items: { select: { menuItem: { select: { name: true, isAvailable: true } } } } } });
      if (!c || c.isAvailable === false) {
        return { error: 'A combo in your cart is no longer available.', line };
      }
      // Staff see this next to the price instead (see price() in phone-orders).
      const gone = body.phoneOrder ? undefined : c.items.find((i) => !i.menuItem.isAvailable);
      if (gone) return { error: `Combo cannot be ordered: ${gone.menuItem.name} is currently unavailable`, line };
      if (!body.phoneOrder && !isComboOrderable(c)) return { error: 'A combo in your cart is no longer available.', line };
      {
        const priced = priceForCombo({ id: c.id, price: Number(c.price) }, hhRules, hhNow);
        lines.push({ comboId: c.id, unitPrice: priced.effectivePrice, quantity: it.quantity });
      }
    } else {
      return { error: 'An item in your cart is missing. Please add it again.', line };
    }
  }

  const autoCoupon = body.autoCoupon && !body.couponCode && customerId && !body.phoneOrder
    ? await bestAutoCoupon(customerId, branch.restaurantId, clampTwo(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0)))
    : null;
  // From here on a chosen coupon is a typed one, because that is how placeOrder will receive it.
  const couponCode = body.couponCode || autoCoupon;

  // Zone-authoritative delivery terms — identical resolution to placeOrder so the
  // preview equals the charged fee. Only for DELIVERY with a chosen address.
  const isDelivery = fulfillmentType === 'DELIVERY';
  let deliveryFeeOverride: number | undefined;
  let zone: { etaMinutes: number; minOrderPaise: number } | null = null;
  let zoneBlock: { reason: string; message: string; minOrderPaise?: number } | null = null;
  if (isDelivery && address && !hasMapPosition(address)) {
    zoneBlock = { reason: 'PIN_REQUIRED', message: PIN_REQUIRED };
  } else if (isDelivery && address) {
    const subtotalPaise = Math.round(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0) * 100);
    const terms = await resolveDeliveryTerms({ branch, address, subtotalPaise: body.phoneOrder && !lines.length ? null : subtotalPaise });
    if (terms.kind === 'zone') {
      deliveryFeeOverride = terms.feeRupees;
      zone = { etaMinutes: terms.etaMinutes, minOrderPaise: terms.minOrderPaise };
    } else if (terms.kind === 'reject') {
      zoneBlock = { reason: terms.reason, message: terms.message.replace(/^[A-Z_]+: /, ''), minOrderPaise: terms.minOrderPaise };
      // Staff see the area's real fee and time while the minimum is not reached yet.
      if (body.phoneOrder && terms.reason === 'MIN_ORDER_NOT_MET') {
        deliveryFeeOverride = terms.feeRupees;
        zone = { etaMinutes: terms.etaMinutes ?? 0, minOrderPaise: terms.minOrderPaise ?? 0 };
      }
    } else {
      const message = await radiusRefusal(branch, address);
      if (message) zoneBlock = { reason: 'OUT_OF_RANGE', message };
    }
  }

  // P1-7: placeOrder auto-applies the signup bonus (on the subtotal); the preview must too.
  let bonusApplied = 0;
  if (customerId && !body.phoneOrder && !testMode) {
    const sub = clampTwo(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
    bonusApplied = (await previewSignupBonusForUser(customerId, sub).catch(() => ({ appliedAmount: 0 }))).appliedAmount;
  }

  const base = {
    lines,
    taxRatePct: branch.taxRatePct,
    baseDeliveryFee: isDelivery ? Number(branch.baseDeliveryFee) : 0,
    perKmDeliveryFee: isDelivery ? Number(branch.perKmDeliveryFee) : 0,
    // Packaging applies to delivery + pickup but not dine-in (served at table).
    packagingFee: body.fulfillmentType === 'DINE_IN' ? 0 : Number(branch.packagingFee),
    branch: { lat: branch.latitude, lng: branch.longitude },
    delivery: isDelivery && address ? { lat: address.latitude, lng: address.longitude } : null,
    deliveryFeeOverride
  };
  const { offers, coupon, code, list } = await resolveDiscounts({
    lines, branch, fulfillmentType, customerId, phoneOrder: body.phoneOrder, exceptOrderId: body.exceptOrderId,
    deliveryFee: pricing(base).deliveryFee, couponCode, offerCode: couponCode, listOffers: body.listOffers
  });
  const r = pricing({
    ...base, coupon, offers,
    walletApplied: testMode ? 0 : Math.min(body.walletApply ?? 0, WALLET_MAX_PER_ORDER),
    loyaltyApplied: testMode ? 0 : Math.min(body.loyaltyApply ?? 0, LOYALTY_MAX_REDEEM_PER_ORDER),
    signupBonusApplied: bonusApplied
  });
  return {
    ...r, taxRatePct: branch.taxRatePct, zone, zoneBlock, autoCoupon,
    /** A test order: no wallet, points or signup bonus, so the checkout hides them. */
    testMode,
    /** What became of the entered (or automatic) code. */
    code,
    /** The price of one of each line, in the order sent. */
    unitPrices: lines.map((l) => l.unitPrice),
    offerList: list,
    /** For the cart, and only when the customer could have chosen another branch. */
    branchName: body.listOffers && !body.phoneOrder && (await customerBranches(branch.restaurantId)).length > 1 ? `${branch.name}, ${branch.line1}, ${branch.city}` : null
  };
}
