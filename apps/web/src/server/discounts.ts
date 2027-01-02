/**
 * The one place that works out the discounts of an order. The cart and checkout (quoteCart) and placeOrder all call it,
 * so what the customer is promised is what is charged.
 */
import { prisma } from './db';
import { clampTwo } from '@/lib/utils';
import { humanizeReason } from '@/lib/offer-reason';
import { chooseDiscounts } from './checkout-rules';
import { pricing } from './pricing';
import { couponRefusal, isFirstOrderCoupon, ordersNeeded } from './coupons';
import { couponCodeExistsElsewhere, customerOffer, firstOrderUsed, loadAndApplyOffers, loadOfferByCode, NOT_ORDERED, type OfferCartLine, type OfferContext } from './offers';

export interface DiscountInput {
  lines: { menuItemId?: string; comboId?: string; categoryId?: string | null; unitPrice: number; quantity: number }[];
  branch: { id: string; restaurantId: string };
  fulfillmentType: NonNullable<OfferContext['fulfillmentType']>;
  /** What delivery costs before any discount. */
  deliveryFee: number;
  /** Null for a visitor, or a phone caller who has no account yet. */
  customerId: string | null;
  /** Nothing personal: no first-order or "after N orders" discount. */
  phoneOrder?: boolean;
  /** The phone order this one replaces: its own use of a code does not count. */
  exceptOrderId?: string;
  /** What the customer typed. It may be a code of the Coupons screen or of an offer. */
  couponCode?: string | null;
  offerCode?: string | null;
  /** Also return every offer with its verdict, for the list in the cart. */
  listOffers?: boolean;
}

/** What became of the typed code. `message` says why it is not used. */
export interface CodeVerdict {
  code: string;
  name: string | null;
  applied: boolean;
  /** Set when the code is one of an offer. */
  offerId: string | null;
  amountOff: number;
  freeDelivery: boolean;
  message: string | null;
  usedUp?: boolean;
}

const norm = (code?: string | null) => code?.trim().toUpperCase() || null;

/** Online orders that count as "ordered before". */
export const countOrders = (customerId: string) =>
  prisma.order.count({ where: { customerId, isTest: false, source: 'ONLINE', status: { notIn: NOT_ORDERED } } });

/** The coupon as pricing() takes it. */
export const couponAmounts = (c: { flatOff: unknown; percentOff: number | null; minOrderAmount: unknown; maxDiscount: unknown }) => ({
  flatOff: c.flatOff ? Number(c.flatOff) : null,
  percentOff: c.percentOff,
  minOrderAmount: c.minOrderAmount ? Number(c.minOrderAmount) : null,
  maxDiscount: c.maxDiscount ? Number(c.maxDiscount) : null
});

/** A code of the Coupons screen. Null: this restaurant has no such coupon. */
async function findCoupon(code: string, d: DiscountInput, subtotal: number) {
  const c = await prisma.coupon.findUnique({ where: { code }, include: { branch: { select: { restaurantId: true } } } });
  if (!c || (c.branchId && c.branch?.restaurantId !== d.branch.restaurantId)) return null;
  const coupon = { ...couponAmounts(c), id: c.id, perUserLimit: c.perUserLimit ?? 1, firstOrderOnly: isFirstOrderCoupon(c) };

  const refusal = async (): Promise<{ message: string; usedUp?: boolean } | null> => {
    const message = couponRefusal(c, { restaurantId: d.branch.restaurantId });
    if (message) return { message };
    if (coupon.minOrderAmount && subtotal < coupon.minOrderAmount) return { message: `Add more items to reach ₹${coupon.minOrderAmount}` };
    const after = ordersNeeded(c);
    if (d.phoneOrder && (coupon.firstOrderOnly || after != null)) return { message: 'This code works only for orders the customer places online.' };
    if (!d.customerId) return null; // a phone caller without an account yet
    if (coupon.firstOrderOnly && (await firstOrderUsed(prisma, d.customerId))) return { message: 'For first-time customers only' };
    if (after != null && (await countOrders(d.customerId)) < after) return { message: `This code works after ${after} orders.` };
    const used = await prisma.couponRedemption.count({
      where: { couponId: c.id, userId: d.customerId, ...(d.exceptOrderId ? { orderId: { not: d.exceptOrderId } } : {}) }
    });
    return used >= coupon.perUserLimit ? { message: 'You have already used this coupon the maximum number of times.', usedUp: true } : null;
  };
  const refused = await refusal();
  return { code: c.code, coupon: refused ? null : coupon, refused };
}

export async function resolveDiscounts(d: DiscountInput) {
  const subtotal = clampTwo(d.lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
  const couponCode = norm(d.couponCode);
  const offerCode = norm(d.offerCode);
  const ctx = {
    cart: d.lines.map((l): OfferCartLine => ({
      menuItemId: l.menuItemId ?? `combo:${l.comboId}`, isCombo: !l.menuItemId, categoryId: l.categoryId ?? null, unitPrice: l.unitPrice, quantity: l.quantity
    })),
    subtotal,
    channel: 'ONLINE' as const,
    fulfillmentType: d.fulfillmentType,
    deliveryFee: d.deliveryFee,
    branchId: d.branch.id,
    restaurantId: d.branch.restaurantId,
    customerId: d.customerId,
    generalOnly: !!d.phoneOrder,
    exceptOrderId: d.exceptOrderId,
    now: new Date()
  };

  // A visitor gets no discounts until they sign in: most of them depend on who is asking.
  const known = !!d.customerId || !!d.phoneOrder;
  const offersOpen = known && d.lines.length > 0;
  const found = known && couponCode ? await findCoupon(couponCode, d, subtotal) : null;
  const auto = offersOpen ? (await loadAndApplyOffers(ctx, { autoOnly: true })).winners : [];
  const typed = offersOpen && offerCode ? await loadOfferByCode(offerCode, ctx) : null;
  const chosen = chooseDiscounts({ subtotal, auto, typed: typed?.winner ?? null, coupon: found?.coupon ?? null, deliveryFee: d.deliveryFee });

  let code: CodeVerdict | null = null;
  const entered = couponCode ?? offerCode;
  if (entered) {
    const offer = typed?.evaluation?.offer;
    const used = chosen.offers.find((o) => o.id === offer?.id);
    const applied = !!chosen.coupon || !!used;
    const usable = !!found?.coupon || !!typed?.winner;
    code = {
      code: entered,
      name: offer?.name ?? null,
      applied,
      offerId: offer?.id ?? null,
      amountOff: used?.amountOff ?? (chosen.coupon ? pricing({ lines: d.lines, taxRatePct: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0, coupon: chosen.coupon }).discountAmount : 0),
      freeDelivery: used?.breakdown.type === 'FREE_DELIVERY',
      message: applied ? null
        : !known ? 'Please sign in to use a coupon code.'
        : usable ? 'Your other offer saves you more, so this code is not used.'
        : found?.refused ? found.refused.message
        : typed?.evaluation && !typed.evaluation.result.eligible ? humanizeReason(typed.evaluation.result.reason).msg
        : (await couponCodeExistsElsewhere(entered, d.customerId)) ? 'This code is for a different restaurant. Add items from that restaurant to use it.'
        : 'Code is invalid or not applicable',
      ...(found?.refused?.usedUp && !applied && !typed?.winner ? { usedUp: true } : {})
    };
  }

  const list = d.listOffers && offersOpen
    ? (await loadAndApplyOffers(ctx, { includeAll: true })).evaluations.map((e) => ({ offer: customerOffer(e.offer), result: e.result }))
    : undefined;
  return { ...chosen, code, list };
}
