/** The price preview of a cart. It mirrors placeOrder, so the total shown is the total charged. */
import { hasMapPosition } from '@/lib/geo/place';
import { prisma } from '@/server/db';
import { pricing, type OfferReward } from '@/server/pricing';
import { firstOrderUsed, loadAndApplyOffers, loadOfferByCode, NOT_ORDERED } from '@/server/offers';
import { resolveDeliveryTerms } from '@/server/delivery/placement';
import { chooseDiscounts, PIN_REQUIRED, radiusRefusal } from '@/server/checkout-rules';
import { resolveLineSelections } from '@/server/menu-selections';
import { loadRulesForRestaurant, priceForItem, priceForCombo } from '@/server/happy-hours';
import { clampTwo } from '@/lib/utils';
import { previewSignupBonusForUser } from '@/server/signup-bonus';
import { isCategoryAvailableNow, isComboOrderable, isDishAvailableNow } from '@/server/category-availability';
import { FIRST_ORDER_COUPON, isFirstOrderCoupon, isLegacyCouponUsable, ordersNeeded } from '@/server/coupons';

export interface QuoteInput {
  branchId: string;
  items: { menuItemId?: string; comboId?: string; quantity: number; selectedVariantId?: string | null; selectedModifierOptionIds?: string[] }[];
  fulfillmentType?: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  couponCode?: string;
  /** With no code entered: use the best coupon the restaurant marked to apply by itself, and return its code as `autoCoupon`. */
  autoCoupon?: boolean;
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
}

type CouponAmounts = { flatOff: unknown; percentOff: number | null; minOrderAmount: unknown; maxDiscount: unknown };
const couponInput = (c: CouponAmounts) => ({
  flatOff: c.flatOff ? Number(c.flatOff) : null,
  percentOff: c.percentOff,
  minOrderAmount: c.minOrderAmount ? Number(c.minOrderAmount) : null,
  maxDiscount: c.maxDiscount ? Number(c.maxDiscount) : null
});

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
  const ordered = await prisma.order.count({ where: { customerId, source: 'ONLINE', status: { notIn: NOT_ORDERED } } });
  const isFirst = usable.some(isFirstOrderCoupon) && !(await firstOrderUsed(prisma, customerId));
  let best: { code: string; off: number } | null = null;
  for (const c of usable) {
    if (isFirstOrderCoupon(c) ? !isFirst : ordered < (ordersNeeded(c) ?? Infinity)) continue;
    const off = pricing({ lines: [{ unitPrice: subtotal, quantity: 1 }], taxRatePct: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0, coupon: couponInput(c) }).discountAmount;
    if (off > (best?.off ?? 0)) best = { code: c.code, off };
  }
  return best?.code ?? null;
}

/** `error`: a line cannot be ordered, so there is no total to show. */
export async function quoteCart(body: QuoteInput) {
  const branch = await prisma.branch.findUniqueOrThrow({ where: { id: body.branchId } });
  const { customerId, address } = body;
  const fulfillmentType = body.fulfillmentType ?? 'DELIVERY';

  // Priced lines (for tax/total) + an offer cart (menu items carry id/category
  // so the Offer engine can scope item/category-restricted offers).
  const lines: { unitPrice: number; quantity: number }[] = [];
  const offerCart: { menuItemId: string; categoryId: string | null; unitPrice: number; quantity: number }[] = [];
  // Line pricing MUST mirror placeOrder(): variant price replaces base, happy-hour
  // discounts the size-level price, modifier deltas are added AFTER happy hour.
  // The subtotal feeds resolveDeliveryTerms, so any drift here would make the
  // previewed zone fee / min-order differ from what placeOrder charges/enforces.
  const hhNow = new Date();
  const hhRules = await loadRulesForRestaurant(branch.restaurantId, hhNow);
  for (const it of body.items) {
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
        return { error: m ? `Item not available: ${m.name}` : 'An item in your cart is no longer on this menu.' };
      }
      // Staff see this next to the price instead (see price() in phone-orders).
      if (!body.phoneOrder && !(isCategoryAvailableNow(m.category, hhNow).available && isDishAvailableNow(m.availabilities, hhNow).available)) return { error: `${m.name} is not served right now.` };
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
          return { error: e instanceof Error ? e.message : 'Invalid selection' };
        }
        const lineBasePrice = selections.variant ? selections.variant.price : Number(m.price);
        if (lineBasePrice + selections.modifierDelta <= 0 || selections.variant?.price === 0) return { error: `${m.name} has no price yet, so it cannot be ordered.` };
        const priced = priceForItem({ id: m.id, categoryId: m.category.id, price: lineBasePrice }, hhRules, hhNow);
        const unitPrice = clampTwo(priced.effectivePrice + selections.modifierDelta);
        lines.push({ unitPrice, quantity: it.quantity });
        offerCart.push({ menuItemId: m.id, categoryId: m.categoryId ?? null, unitPrice, quantity: it.quantity });
      }
    } else if (it.comboId) {
      // P2-15: branch-scoped like placeOrder (a combo id from another branch is not orderable here).
      const c = await prisma.combo.findFirst({ where: { id: it.comboId, branchId: body.branchId }, include: { items: { select: { menuItem: { select: { name: true, isAvailable: true } } } } } });
      if (!c || c.isAvailable === false) {
        return { error: 'A combo in your cart is no longer available.' };
      }
      // Staff see this next to the price instead (see price() in phone-orders).
      const gone = body.phoneOrder ? undefined : c.items.find((i) => !i.menuItem.isAvailable);
      if (gone) return { error: `Combo cannot be ordered: ${gone.menuItem.name} is currently unavailable` };
        if (!body.phoneOrder && !isComboOrderable(c)) return { error: 'A combo in your cart is no longer available.' };
      {
        const priced = priceForCombo({ id: c.id, price: Number(c.price) }, hhRules, hhNow);
        lines.push({ unitPrice: priced.effectivePrice, quantity: it.quantity });
      }
    } else {
      return { error: 'An item in your cart is missing. Please add it again.' };
    }
  }

  const autoCoupon = body.autoCoupon && !body.couponCode && customerId && !body.phoneOrder
    ? await bestAutoCoupon(customerId, branch.restaurantId, clampTwo(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0)))
    : null;
  // From here on a chosen coupon is a typed one, because that is how placeOrder will receive it.
  const couponCode = body.couponCode || autoCoupon;

  // Legacy coupon path (kept for backward compatibility with /admin/coupons).
  let coupon = null as null | { flatOff?: number | null; percentOff?: number | null; minOrderAmount?: number | null; maxDiscount?: number | null };
  if (couponCode) {
    const c = await prisma.coupon.findUnique({
      where: { code: couponCode },
      include: { branch: { select: { restaurantId: true } } }
    });
    // Same eligibility as placeOrder(): restaurant scope, start/end date, usage limit.
    if (
      c && isLegacyCouponUsable(c, { restaurantId: branch.restaurantId }) &&
      !(isFirstOrderCoupon(c) && (body.phoneOrder || (customerId && (await firstOrderUsed(prisma, customerId)))))
    ) {
      coupon = couponInput(c);
    }
  }

  // New Offer engine — auto-applied offers + the entered code. This MUST mirror
  // placeOrder() exactly so the previewed total equals the charged total.
  let offers: OfferReward[] = [];
  if ((customerId || body.phoneOrder) && offerCart.length > 0) {
    const offerSubtotal = clampTwo(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0)); // combos count too
    const offerCtx = {
      cart: offerCart,
      subtotal: offerSubtotal,
      channel: 'ONLINE' as const,
      // P1-7: fulfillment-scoped offers must evaluate exactly as placeOrder does.
      fulfillmentType,
      branchId: branch.id,
      restaurantId: branch.restaurantId,
      customerId,
      generalOnly: body.phoneOrder,
      exceptOrderId: body.exceptOrderId,
      now: new Date()
    };
    try {
      const auto = (await loadAndApplyOffers(offerCtx, { autoOnly: true })).winners;
      const typed = couponCode ? (await loadOfferByCode(couponCode, offerCtx))?.winner ?? null : null;
      ({ offers, coupon } = chooseDiscounts({ subtotal: offerSubtotal, auto, typed, coupon }));
    } catch {
      /* offer resolution is best-effort for the preview — never blocks a quote */
    }
  }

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
  if (customerId && !body.phoneOrder) {
    const sub = clampTwo(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
    bonusApplied = (await previewSignupBonusForUser(customerId, sub).catch(() => ({ appliedAmount: 0 }))).appliedAmount;
  }

  const r = pricing({
    lines,
    taxRatePct: branch.taxRatePct,
    baseDeliveryFee: isDelivery ? Number(branch.baseDeliveryFee) : 0,
    perKmDeliveryFee: isDelivery ? Number(branch.perKmDeliveryFee) : 0,
    // Packaging applies to delivery + pickup but not dine-in (served at table).
    packagingFee: body.fulfillmentType === 'DINE_IN' ? 0 : Number(branch.packagingFee),
    branch: { lat: branch.latitude, lng: branch.longitude },
    delivery: isDelivery && address ? { lat: address.latitude, lng: address.longitude } : null,
    deliveryFeeOverride,
    coupon,
    offers,
    walletApplied: body.walletApply,
    loyaltyApplied: body.loyaltyApply,
    signupBonusApplied: bonusApplied
  });
  return { ...r, taxRatePct: branch.taxRatePct, zone, zoneBlock, autoCoupon };
}
