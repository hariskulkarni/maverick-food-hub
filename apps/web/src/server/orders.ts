/**
 * Order machine + side effects.
 *
 * Single source of truth for status transitions. Every transition writes an
 * `OrderStatusEvent`, fires a realtime event on `order:{id}` and `branch:{branch}:orders`,
 * dispatches the appropriate customer notification, and updates ETA timestamps.
 */

import { hasMapPosition } from '@/lib/geo/place';
import { OrderStatus, PaymentMethod, PaymentStatus, AssignmentStatus, FulfillmentType, Prisma, OrderEventSource, OrderSource, type PhoneOrderClosedReason } from '@prisma/client';
import { releaseAssignmentOnOrderClose } from './rider-assignment-release';
import { addDeliveryExtras } from './rider-trip-pay';
import { markCodCollectedOnDelivery } from './rider-cod';
import { prisma } from './db';
import { publish } from './realtime';
import { notify } from './notifications';
import { genDeliveryOtp, genOrderCode, STATUS_LABELS } from '@/lib/utils';
import { pricing, type OfferReward } from './pricing';
import { isOnlineMethod, precheckYoupiPayment, startOnlinePayment } from './payments/online';
import { ONLINE_MIN_MESSAGE, RAZORPAY_MIN_PAISE } from './payments/razorpay';
import { isDirectUpiPrepayment } from './payments/youpi-order-policy';
import { youpiEnabledForRestaurant } from './payments';
import { isCategoryAvailableNow, isDishAvailableNow } from './category-availability';
import { log } from './log';
import { brand } from '@/lib/brand';
import { assertFirstOrder, firstOrderUsed, loadAndApplyOffers, loadOfferByCode, lockCustomer, recordRedemption, type OfferCartLine } from './offers';
import { audit } from './audit';
import { notifyRidersOfNewOrder, sendOrderLostPush } from './rider-push';
import { maybeOfferAsBatch } from './batch-dispatch';
import { resolveQualifyingFreebie, grantFreebieTx, restoreFreebieStock } from './freebies';
import { clampTwo } from '@/lib/utils';
import { PICKUP_PREPAID } from '@/lib/checkout-helpers';
import { loyaltyPointsForSubtotal } from '@/lib/loyalty';
import { loadRulesForRestaurant, priceForItem, priceForCombo } from './happy-hours';
import { refreshChallengeProgressForOrder } from './challenges';
import { previewSignupBonusForUser, holdSignupBonusForOrder, commitSignupBonusForOrder, restoreSignupBonusForOrder } from './signup-bonus';
import { sendDeliveryOtpSms } from './notify-templates';
import { pushOrderMilestone } from './push/milestones';
import { pushNewOrderToStaff } from './push/staff-orders';
import { requestFeedbackOnDelivered } from './reviews/feedback-request';
import { resolveLineSelections } from './menu-selections';
import { isFirstOrderCoupon, isLegacyCouponUsable } from './coupons';
import { groupOrderChannel } from './group-scope';
import { resolveDeliveryTerms } from './delivery/placement';
import { chooseDiscounts, PIN_REQUIRED, radiusRefusal } from './checkout-rules';
import { branchOrdering } from './branch-pause';
import { isBranchOpenAt, isScheduledTimeInsideOpenWindow } from './operating-hours';
import { isCancelStatus, isPgPrepayOrder, settlePgOrderOnCancel } from './pg/order-state';
import { debitWalletForOrder, redeemPointsForOrder, releaseOrderBenefitsOnCancel, takeBackEarnedPoints } from './order-benefits';
import { predictPrepMinutes } from './dispatch/prep';
import { cookingStartsAt, prepChoice } from '@/lib/prep-time';
import { enqueueNovaryqCancel, enqueueNovaryqComplete, enqueueNovaryqPush } from './novaryq/push';

// State machine. Cancellation is allowed from any pre-delivery state into the
// matching CANCELLED_BY_* terminal. Legacy CANCELLED is kept for back-compat.
export const ALLOWED_NEXT: Record<OrderStatus, OrderStatus[]> = {
  // Pre-payment funnel
  PAYMENT_PENDING:          [OrderStatus.RECEIVED, OrderStatus.PAYMENT_FAILED, OrderStatus.CANCELLED_BY_CUSTOMER, OrderStatus.CANCELLED_BY_ADMIN],
  PAYMENT_FAILED:           [OrderStatus.RECEIVED, OrderStatus.CANCELLED_BY_CUSTOMER, OrderStatus.CANCELLED_BY_ADMIN, OrderStatus.CANCELLED],
  // Restaurant funnel
  RECEIVED:                 [OrderStatus.ACCEPTED, OrderStatus.CANCELLED_BY_CUSTOMER, OrderStatus.CANCELLED_BY_RESTAURANT, OrderStatus.CANCELLED_BY_ADMIN, OrderStatus.CANCELLED, OrderStatus.PAYMENT_FAILED],
  ACCEPTED:                 [OrderStatus.PREPARING, OrderStatus.CANCELLED_BY_RESTAURANT, OrderStatus.CANCELLED_BY_ADMIN, OrderStatus.CANCELLED],
  PREPARING:                [OrderStatus.READY, OrderStatus.CANCELLED_BY_RESTAURANT, OrderStatus.CANCELLED_BY_ADMIN, OrderStatus.CANCELLED],
  // DELIVERED is reachable directly from READY for PICKUP + DINE_IN orders
  // (customer collects at counter / meal served at table — no rider leg). The
  // transition handler gates the rider-pool dispatch on fulfillmentType, so a
  // DELIVERY order still flows READY → OUT_FOR_DELIVERY as before. A DELIVERY order
  // no rider has taken may be delivered or cancelled by the restaurant (noActiveRider).
  READY:                    [OrderStatus.RIDER_ASSIGNED, OrderStatus.OUT_FOR_DELIVERY, OrderStatus.DELIVERED, OrderStatus.CANCELLED_BY_RESTAURANT, OrderStatus.CANCELLED_BY_ADMIN, OrderStatus.CANCELLED],
  // Rider funnel
  RIDER_ASSIGNED:           [OrderStatus.RIDER_REACHED_RESTAURANT, OrderStatus.PICKED_UP, OrderStatus.OUT_FOR_DELIVERY, OrderStatus.CANCELLED_BY_ADMIN],
  RIDER_REACHED_RESTAURANT: [OrderStatus.PICKED_UP, OrderStatus.OUT_FOR_DELIVERY, OrderStatus.CANCELLED_BY_ADMIN],
  PICKED_UP:                [OrderStatus.OUT_FOR_DELIVERY, OrderStatus.RIDER_REACHED_CUSTOMER, OrderStatus.DELIVERY_FAILED, OrderStatus.CANCELLED_BY_ADMIN],
  OUT_FOR_DELIVERY:         [OrderStatus.RIDER_REACHED_CUSTOMER, OrderStatus.DELIVERED, OrderStatus.DELIVERY_FAILED, OrderStatus.CANCELLED_BY_ADMIN, OrderStatus.CANCELLED],
  RIDER_REACHED_CUSTOMER:   [OrderStatus.DELIVERED, OrderStatus.DELIVERY_OTP_FAILED, OrderStatus.CUSTOMER_UNREACHABLE, OrderStatus.DELIVERY_FAILED, OrderStatus.CANCELLED_BY_ADMIN],
  // Delivery failure recovery
  DELIVERY_OTP_FAILED:      [OrderStatus.DELIVERED, OrderStatus.DELIVERY_FAILED, OrderStatus.CANCELLED_BY_ADMIN],
  CUSTOMER_UNREACHABLE:     [OrderStatus.DELIVERED, OrderStatus.DELIVERY_FAILED, OrderStatus.CANCELLED_BY_ADMIN],
  DELIVERY_FAILED:          [OrderStatus.REFUND_PENDING, OrderStatus.CANCELLED_BY_ADMIN],
  // Happy ending. A refund in progress leaves the order DELIVERED (transitionOrder ignores
  // REFUND_PENDING / REFUND_INITIATED here); only a completed full refund ends in REFUNDED.
  DELIVERED:                [OrderStatus.REFUND_PENDING, OrderStatus.REFUND_INITIATED, OrderStatus.REFUNDED],
  // Cancellation terminals
  CANCELLED:                [],
  CANCELLED_BY_CUSTOMER:    [OrderStatus.REFUND_PENDING],
  CANCELLED_BY_RESTAURANT:  [OrderStatus.REFUND_PENDING],
  CANCELLED_BY_ADMIN:       [OrderStatus.REFUND_PENDING],
  // Refund funnel
  REFUND_PENDING:           [OrderStatus.REFUND_INITIATED, OrderStatus.REFUNDED],
  REFUND_INITIATED:         [OrderStatus.REFUNDED],
  REFUNDED:                 []
};

export class OrderTransitionError extends Error {}
/** Direct-UPI checkout refused for this restaurant (disabled/unconfigured). Client error, not a server fault. */
export class PgUnavailableError extends Error {}
/** Checkout refused for a reason the customer can fix (bad method for the total, closed, …). HTTP 400. */
export class CheckoutRejectedError extends Error {}

/** Assignment states that still hold a rider load slot. */
const RIDER_ACTIVE_ASSIGNMENT: AssignmentStatus[] = [AssignmentStatus.PENDING, AssignmentStatus.ACCEPTED, AssignmentStatus.PICKED_UP];

export interface PlaceOrderInput {
  branchId: string;
  customerId: string;
  addressId?: string | null;
  items: {
    menuItemId?: string;
    comboId?: string;
    quantity: number;
    notes?: string;
    /** Chosen variant (size) for this menu item. Its price replaces the base. */
    selectedVariantId?: string | null;
    /** Chosen modifier option ids (add-ons etc.). Deltas add to the line price. */
    selectedModifierOptionIds?: string[];
  }[];
  /** Legacy /admin/coupons-style code. Kept for back-compat. */
  couponCode?: string;
  /**
   * New Offer-engine code (e.g. customer typed a campaign code). Auto-apply
   * offers are also resolved server-side even when this is absent.
   */
  offerCode?: string;
  paymentMethod: PaymentMethod;
  /** Opt-in Flavrly PG rail (experimental). Only honoured for online methods. */
  paymentRail?: 'youpi';
  customerNotes?: string;
  walletApply?: number;
  loyaltyApply?: number;
  /**
   * Fulfillment type. Defaults to DELIVERY (existing behaviour). PICKUP and
   * DINE_IN skip rider assignment + delivery fee. DINE_IN additionally
   * requires `reservationId` so the deposit credit + discount apply.
   */
  fulfillmentType?: FulfillmentType;
  /** Future slot for a scheduled order (must be within operating hours). */
  scheduledFor?: Date | string | null;
  /** DINE_IN only — the confirmed reservation this order redeems. */
  reservationId?: string | null;
  /** Unique per customer: a second order with the same value is refused by the database. */
  clientRequestId?: string;
  /**
   * Taken by staff on a call. The caller is not signed in, so nothing personal is used: no signup bonus, wallet,
   * points or personal offers. `save` writes the PhoneOrder in the same transaction. No payment session is opened.
   */
  phone?: { staffId: string; save: (tx: Prisma.TransactionClient, orderId: string) => Promise<void> };
}

export async function placeOrder(input: PlaceOrderInput) {
  const directUpiAwaitingBank = isDirectUpiPrepayment(input.paymentMethod, input.paymentRail);
  // Every online order (Flavrly PG, PhonePe, Razorpay) waits in PAYMENT_PENDING — hidden from the
  // kitchen, KOT, riders, auto-accept and GMV — until a server-verified capture moves it to RECEIVED
  // (PhonePe reconcile, Razorpay webhook/verify, Flavrly PG ORDER_RELEASE).
  const awaitingPayment = isOnlineMethod(input.paymentMethod);
  const branch = await prisma.branch.findUniqueOrThrow({
    where: { id: input.branchId },
    include: { hours: true } as any,
  } as any) as any;
  // Paused/inactive branches reject *new* orders. In-flight orders continue
  // through transitionOrder unaffected. validate-address surfaces this earlier
  // in the funnel but a direct POST to /api/orders must still be guarded.
  const ordering = await branchOrdering(branch);
  if (!ordering.open) throw new CheckoutRejectedError(ordering.message);
  // Flavrly PG: refuse BEFORE committing an order. Otherwise a disabled or
  // unconfigured restaurant would leave a PAYMENT_PENDING order with no session.
  if (directUpiAwaitingBank && !(await youpiEnabledForRestaurant(branch.restaurantId))) {
    throw new PgUnavailableError('Flavrly PG is not available for this restaurant.');
  }

  // Operating-hours guard. Same data the customer storefront uses to render
  // the "Closed — opens at X" banner; replicated here so a direct API call
  // (curl, mobile app, replayed request) can't bypass the front-end.
  // Policy (per product decision 2026-06-01):
  //   • ASAP order while CLOSED → reject
  //   • SCHEDULED order while OPEN → allow only if scheduledFor falls inside
  //     a future open window
  //   • SCHEDULED order while CLOSED → allow if scheduledFor inside next open
  //     window (so customers can pre-order before opening time)
  const nowForHours = new Date();
  const openStatus = isBranchOpenAt((branch.hours ?? []) as any, nowForHours);
  const scheduledForGuard = input.scheduledFor
    ? input.scheduledFor instanceof Date
      ? input.scheduledFor
      : new Date(input.scheduledFor)
    : null;
  if (scheduledForGuard && !Number.isNaN(scheduledForGuard.getTime())) {
    if (scheduledForGuard.getTime() <= nowForHours.getTime()) {
      throw new CheckoutRejectedError('Scheduled time must be in the future.');
    }
    if (!isScheduledTimeInsideOpenWindow((branch.hours ?? []) as any, scheduledForGuard)) {
      throw new CheckoutRejectedError(
        `Scheduled time is outside operating hours. ${openStatus.label}`,
      );
    }
  } else if (!openStatus.isOpen) {
    // No scheduledFor + branch closed = trying to order ASAP outside hours.
    throw new CheckoutRejectedError(
      `Restaurant is closed. ${openStatus.label}. Pick a scheduled time to pre-order.`,
    );
  }
  // H1: the address must belong to the ordering customer. Resolving by id alone
  // let a customer place an order against another customer's addressId and read
  // that address (street, pincode, lat/lng) back from their own order, and
  // misrouted the delivery.
  const address = input.addressId
    ? await prisma.address.findFirst({ where: { id: input.addressId, userId: input.customerId } })
    : null;
  if (input.addressId && !address) {
    throw new CheckoutRejectedError('Selected address could not be found');
  }

  // Load happy-hour rules once for the branch's restaurant. The resolver
  // applies them per-line below so each item / combo locks in the price that
  // was in effect at the moment of order placement. This is also our
  // server-side authority for price-locking — even if the cart held a stale
  // higher price, the order ledger uses what's active *now*.
  const branchWithRestaurant = await prisma.branch.findUnique({
    where: { id: input.branchId },
    select: {
      restaurantId: true,
      restaurant: {
        select: {
          allowFreebies: true,
          parentId: true,
          // Order-flow toggles — enforced server-side below so a direct API call
          // can't use a fulfillment mode the restaurant has switched off.
          selfPickupEnabled: true,
          scheduledOrdersEnabled: true,
          dineInEnabled: true
        }
      }
    }
  });
  const hhNow = new Date();
  const hhRules = branchWithRestaurant
    ? await loadRulesForRestaurant(branchWithRestaurant.restaurantId, hhNow)
    : [];
  // Track which happy-hour rule was applied to each line for the post-create
  // audit log. Map by index into `lines` so we can attribute savings back.
  const hhAppliedByLine: { ruleId: string; ruleName: string; originalPrice: number; effectivePrice: number; quantity: number }[] = [];

  const lines: { name: string; unitPrice: number; quantity: number; menuItemId?: string; categoryId?: string | null; comboId?: string; notes?: string; selectedVariantName?: string | null; modifiersSummary?: string | null }[] = [];
  for (const it of input.items) {
    if (it.menuItemId) {
      // Include the parent category + its availability rows so we can enforce
      // both the item-level and category-level windows in one round-trip.
      // H2: resolve the item WITHIN this order's branch. Resolving by id alone
      // let a client order branch A with items from branch B — committed under A
      // at B's prices, and B's kitchen never saw it.
      const m = await prisma.menuItem.findFirst({
        where: { id: it.menuItemId, branchId: input.branchId },
        include: {
          category: { include: { availabilities: true } },
          availabilities: true,
          variants: { orderBy: { sortOrder: 'asc' } },
          modifierGroups: { orderBy: { sortOrder: 'asc' }, include: { options: { orderBy: { sortOrder: 'asc' } } } }
        }
      });
      if (!m) throw new CheckoutRejectedError('Item not found for this branch');
      if (!m.isAvailable) throw new CheckoutRejectedError(`Item not available: ${m.name}`);
      // Category schedule guard: if the parent category is disabled or
      // currently off-hours, the item cannot be ordered — even if the item
      // itself is marked available. The customer UI already filters these
      // out; this is the server-side enforcement for direct API callers.
      const catStatus = isCategoryAvailableNow({
        id: m.category.id,
        name: m.category.name,
        isActive: m.category.isActive,
        scheduleEnabled: m.category.scheduleEnabled,
        availabilities: m.category.availabilities
      });
      if (!catStatus.available) {
        const reason = catStatus.reason === 'disabled'
          ? 'category is currently unavailable'
          : catStatus.reason === 'off_hours'
            ? `category "${m.category.name}" is outside ordering hours`
            : `category "${m.category.name}" has no active schedule`;
        throw new CheckoutRejectedError(`Cannot order ${m.name}: ${reason}`);
      }
      if (!isDishAvailableNow(m.availabilities).available) throw new CheckoutRejectedError(`${m.name} is not served right now.`);
      // Variant + modifier resolution. Server-authoritative: the chosen variant
      // price REPLACES the base, and modifier deltas ADD on top. Validation of
      // min/max/required + availability happens here — we never trust client
      // prices. Throws on any invalid selection.
      const selections = resolveLineSelections(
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
      // The base for happy-hour pricing is the variant price when a variant is
      // chosen, otherwise the item's own price. Happy-hour discounts the
      // size-level price; modifier add-ons are never discounted, so we add the
      // modifier delta AFTER the happy-hour resolver runs.
      const lineBasePrice = selections.variant ? selections.variant.price : Number(m.price);
      // A dish saved without a price must not go out free. Gifts have their own line (freebies).
      if (lineBasePrice + selections.modifierDelta <= 0 || selections.variant?.price === 0) throw new CheckoutRejectedError(`${m.name} has no price yet, so it cannot be ordered.`);
      const priced = priceForItem(
        { id: m.id, categoryId: m.category.id, price: lineBasePrice },
        hhRules,
        hhNow
      );
      if (priced.rule) {
        hhAppliedByLine.push({
          ruleId: priced.rule.id,
          ruleName: priced.rule.name,
          originalPrice: priced.originalPrice,
          effectivePrice: priced.effectivePrice,
          quantity: it.quantity
        });
      }
      const lineUnitPrice = clampTwo(priced.effectivePrice + selections.modifierDelta);
      lines.push({
        name: m.name,
        unitPrice: lineUnitPrice,
        quantity: it.quantity,
        menuItemId: m.id,
        categoryId: m.category.id,
        notes: it.notes,
        selectedVariantName: selections.variantName,
        modifiersSummary: selections.modifiersSummary
      });
    } else if (it.comboId) {
      // H2: resolve the combo WITHIN this order's branch (same cross-branch risk).
      const c = await prisma.combo.findFirst({
        where: { id: it.comboId, branchId: input.branchId },
        include: { items: { include: { menuItem: true } } }
      });
      if (!c) throw new CheckoutRejectedError('Combo not found for this branch');
      if (!c.isAvailable) throw new CheckoutRejectedError(`Combo not available: ${c.name}`);
      if (c.items.length < 2) throw new CheckoutRejectedError(`Combo not available: ${c.name}`); // its dishes were deleted
      // Combo is gated on every constituent menu item being available — if any
      // ingredient is 86'd the whole combo cannot be ordered.
      const unavailableItem = c.items.find((i) => !i.menuItem.isAvailable);
      if (unavailableItem) {
        throw new CheckoutRejectedError(`Combo cannot be ordered: ${unavailableItem.menuItem.name} is currently unavailable`);
      }
      // Combos have no menu-category — offers that scope by category won't
      // match combo lines; that's intentional. Happy-hour rules with COMBO or
      // RESTAURANT scope still apply.
      const priced = priceForCombo({ id: c.id, price: Number(c.price) }, hhRules, hhNow);
      if (priced.rule) {
        hhAppliedByLine.push({
          ruleId: priced.rule.id,
          ruleName: priced.rule.name,
          originalPrice: priced.originalPrice,
          effectivePrice: priced.effectivePrice,
          quantity: it.quantity
        });
      }
      lines.push({ name: c.name, unitPrice: priced.effectivePrice, quantity: it.quantity, comboId: c.id, categoryId: null, notes: it.notes });
    } else {
      throw new CheckoutRejectedError('An item in your cart is missing. Please add it again.');
    }
  }

  let coupon: { id: string; flatOff?: number | null; percentOff?: number | null; minOrderAmount?: number | null; maxDiscount?: number | null; perUserLimit: number; firstOrderOnly: boolean } | null = null;
  if (input.couponCode) {
    const found = await prisma.coupon.findUnique({
      where: { code: input.couponCode },
      include: { branch: { select: { restaurantId: true } } }
    });
    // Restaurant scope + start/end date + usage limit (see server/coupons.ts).
    if (
      found && isLegacyCouponUsable(found, { restaurantId: branch.restaurantId }) &&
      !(isFirstOrderCoupon(found) && (input.phone || (await firstOrderUsed(prisma, input.customerId))))
    ) {
      coupon = {
        id: found.id,
        flatOff: found.flatOff ? Number(found.flatOff) : null,
        percentOff: found.percentOff,
        minOrderAmount: found.minOrderAmount ? Number(found.minOrderAmount) : null,
        maxDiscount: found.maxDiscount ? Number(found.maxDiscount) : null,
        // H19: carry perUserLimit so the order path can enforce it (it was
        // written by the admin UI and rendered as "N/user" but never checked).
        perUserLimit: found.perUserLimit ?? 1,
        firstOrderOnly: isFirstOrderCoupon(found)
      };
    }
  }

  // Offer engine resolution: auto-apply winners plus the typed code, then chooseDiscounts keeps
  // only what may be combined.
  // TODO: when the dine-in flow lands, pass channel='DINE_IN' instead.
  const offerCart: OfferCartLine[] = lines
    .filter((l) => l.menuItemId)
    .map((l) => ({ menuItemId: l.menuItemId!, categoryId: l.categoryId ?? null, unitPrice: l.unitPrice, quantity: l.quantity, name: l.name }));
  const offerSubtotal = clampTwo(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
  const offerCtxBase = {
    cart: offerCart,
    subtotal: offerSubtotal,
    channel: 'ONLINE' as const,
    // Fulfillment targeting for BOGO + fulfillment-scoped offers. Defaults to
    // DELIVERY — the same default applied during fulfillment resolution below.
    fulfillmentType: (input.fulfillmentType ?? 'DELIVERY') as 'DELIVERY' | 'PICKUP' | 'DINE_IN',
    branchId: branch.id,
    restaurantId: branch.restaurantId,
    customerId: input.customerId,
    generalOnly: !!input.phone,
    now: new Date()
  };

  const autoOffers = offerCart.length > 0 ? (await loadAndApplyOffers(offerCtxBase, { autoOnly: true })).winners : [];
  const typedOffer = offerCart.length > 0 && input.offerCode ? (await loadOfferByCode(input.offerCode, offerCtxBase))?.winner ?? null : null;
  // Same rule as the checkout quote, so the previewed discount is the charged one.
  const chosen = chooseDiscounts({ subtotal: offerSubtotal, auto: autoOffers, typed: typedOffer, coupon });
  coupon = chosen.coupon;
  const offerWinners = chosen.offers;

  const offerRewards: OfferReward[] = offerWinners.map((w) => ({
    id: w.id,
    name: w.name,
    amountOff: w.amountOff,
    breakdown: w.breakdown
  }));

  // Signup bonus preview — uses subtotal so the engine's per-order cap
  // calculation has the right denominator. We hold the amount inside the
  // order-create transaction below so concurrent checkouts can't double-claim.
  const subtotalForBonus = clampTwo(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
  const bonusPreview = input.phone ? { appliedAmount: 0 } : await previewSignupBonusForUser(input.customerId, subtotalForBonus);

  // Freebie/gift resolution — does this order's subtotal earn a free gift?
  // Read-only selection here (best qualifying in-stock rule); the actual
  // stock claim + ₹0 line insert happens atomically inside the order txn so
  // concurrent qualifying orders can't both grab the last unit. The freebie
  // does NOT change pricing — it's a ₹0 line, revenue is unaffected.
  const qualifyingFreebie = await resolveQualifyingFreebie(
    branch.id,
    subtotalForBonus,
    branchWithRestaurant?.restaurant?.allowFreebies ?? false
  );

  // ── Fulfillment resolution ─────────────────────────────────────────────────
  const fulfillmentType: FulfillmentType = input.fulfillmentType ?? FulfillmentType.DELIVERY;
  const isDelivery = fulfillmentType === FulfillmentType.DELIVERY;

  // Server-side enforcement of the restaurant's order-flow toggles. The UI gates
  // these too, but a direct API caller must not be able to use a mode the
  // restaurant has switched off.
  const flow = branchWithRestaurant?.restaurant;
  if (fulfillmentType === FulfillmentType.PICKUP && flow && !flow.selfPickupEnabled) {
    throw new CheckoutRejectedError('Self-pickup is not available at this restaurant');
  }
  if (fulfillmentType === FulfillmentType.PICKUP && input.paymentMethod === PaymentMethod.COD) {
    throw new CheckoutRejectedError(PICKUP_PREPAID);
  }
  if (fulfillmentType === FulfillmentType.DINE_IN && flow && !flow.dineInEnabled) {
    throw new CheckoutRejectedError('Dine-in is not available at this restaurant');
  }

  // DINE_IN must carry a CONFIRMED reservation belonging to this customer +
  // branch, not already redeemed by another order. We snapshot its deposit +
  // discount % (the reservation honours what was agreed at booking time).
  let reservation: { id: string; depositAmount: number; depositPaid: boolean; discountPct: number } | null = null;
  if (fulfillmentType === FulfillmentType.DINE_IN) {
    if (!input.reservationId) throw new CheckoutRejectedError('Dine-in orders require a reservation');
    const r = await prisma.reservation.findUnique({ where: { id: input.reservationId }, include: { order: true } });
    if (!r) throw new CheckoutRejectedError('Reservation not found');
    if (r.customerId !== input.customerId) throw new CheckoutRejectedError('Reservation belongs to another customer');
    if (r.branchId !== branch.id) throw new CheckoutRejectedError('Reservation is for a different branch');
    if (r.order) throw new CheckoutRejectedError('This reservation has already been redeemed by another order');
    if (r.status === 'PENDING') throw new CheckoutRejectedError('Please pay the reservation deposit before ordering');
    if (r.status !== 'CONFIRMED' && r.status !== 'SEATED') throw new CheckoutRejectedError('Reservation is no longer active');
    reservation = {
      id: r.id,
      depositAmount: Number(r.depositAmount),
      depositPaid: r.depositPaid,
      discountPct: r.discountPct
    };
  }

  // Scheduled-order guard: only honour a future scheduledFor when the restaurant
  // allows scheduling AND the slot is genuinely in the future. Otherwise the
  // order is placed for "now" (scheduledFor stays null). Server-authoritative —
  // the UI gates this too, but a direct API call can't schedule when disabled.
  let scheduledFor: Date | null = null;
  // P1-8: the hours guard above let a closed branch through BECAUSE of scheduledFor; silently dropping
  // it here (scheduling disabled) would place an ASAP order while closed. Refuse instead.
  if (input.scheduledFor && flow && !flow.scheduledOrdersEnabled) {
    throw new CheckoutRejectedError('Scheduled orders are not available at this restaurant.');
  }
  if (input.scheduledFor && flow?.scheduledOrdersEnabled) {
    const when = new Date(input.scheduledFor);
    if (!Number.isNaN(when.getTime()) && when.getTime() > Date.now()) {
      scheduledFor = when;
    }
  }

  // ── Zone-authoritative delivery fee (DELIVERY only) ────────────────────────
  // validate-address is only an advisory pre-check; this is the enforcement
  // point so a direct POST /api/orders can't bypass zone serviceability, the
  // minimum order, or pay the wrong fee. No zones configured => legacy fee.
  let deliveryFeeOverride: number | undefined;
  if (isDelivery && address) {
    // Without a position neither the delivery area nor the distance fee can be checked.
    if (!hasMapPosition(address)) throw new CheckoutRejectedError(PIN_REQUIRED);
    const terms = await resolveDeliveryTerms({
      branch,
      address,
      subtotalPaise: Math.round(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0) * 100)
    });
    if (terms.kind === 'reject') throw new CheckoutRejectedError(terms.message);
    if (terms.kind === 'zone') deliveryFeeOverride = terms.feeRupees;
    const refusal = terms.kind === 'legacy' ? await radiusRefusal(branch, address) : null;
    if (refusal) throw new CheckoutRejectedError(refusal);
  } else if (isDelivery) {
    // No address means nothing to check: serviceability, minimum order and fee would all be skipped.
    throw new CheckoutRejectedError('ZONE_UNAVAILABLE: a delivery address is required');
  }

  const priced = pricing({
    lines: lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity })),
    taxRatePct: branch.taxRatePct,
    // PICKUP + DINE_IN never carry a delivery fee — force both base + per-km to
    // 0 and pass no delivery coords so the distance calc can't add anything.
    baseDeliveryFee: isDelivery ? Number(branch.baseDeliveryFee) : 0,
    perKmDeliveryFee: isDelivery ? Number(branch.perKmDeliveryFee) : 0,
    // Packaging applies to DELIVERY + PICKUP (food is packed to go) but never
    // to DINE_IN (served at the table). DINE_IN forces it to 0.
    packagingFee: fulfillmentType === FulfillmentType.DINE_IN ? 0 : Number(branch.packagingFee),
    branch: { lat: branch.latitude, lng: branch.longitude },
    delivery: isDelivery && address ? { lat: address.latitude, lng: address.longitude } : null,
    deliveryFeeOverride,
    coupon,
    offers: offerRewards,
    walletApplied: input.walletApply ?? 0,
    loyaltyApplied: input.loyaltyApply ?? 0,
    signupBonusApplied: bonusPreview.appliedAmount
  });

  // ── Dine-in deposit credit + reservation discount ───────────────────────────
  // The reservation's % discount comes off the (already-priced) total, then the
  // paid deposit is credited against what remains. Both are clamped so the
  // total never goes negative. We snapshot the deposit credit on the order for
  // reporting (reservationDepositApplied) and fold the discount into
  // discountAmount so existing reports/refunds treat it uniformly.
  let reservationDepositApplied = 0;
  let dineInTotal = priced.total;
  let dineInDiscountAdded = 0;
  if (reservation) {
    dineInDiscountAdded = clampTwo((priced.total * reservation.discountPct) / 100);
    dineInTotal = clampTwo(priced.total - dineInDiscountAdded);
    if (reservation.depositPaid && reservation.depositAmount > 0) {
      reservationDepositApplied = clampTwo(Math.min(reservation.depositAmount, dineInTotal));
      dineInTotal = clampTwo(dineInTotal - reservationDepositApplied);
    }
  }
  const finalTotal = reservation ? dineInTotal : priced.total;
  const finalDiscount = clampTwo(priced.discountAmount + dineInDiscountAdded);

  // Flavrly PG (P0-2): every refusal createPgAttempt can know up front (₹0 total, no binding, caps,
  // velocity) is checked BEFORE the order transaction, so a refusal never leaves a PAYMENT_PENDING
  // order holding the customer's coupon/wallet/points.
  if (directUpiAwaitingBank) {
    const refusal = await precheckYoupiPayment(branch.restaurantId, input.customerId, finalTotal);
    if (refusal) throw new PgUnavailableError(refusal);
  }
  // P0-1: WALLET is a settlement method only for an order the wallet (plus other benefits) fully
  // covers; anything still owed must go through COD or a gateway. And a gateway cannot take ₹0.
  if (input.paymentMethod === PaymentMethod.WALLET && finalTotal > 0) {
    throw new CheckoutRejectedError('Your wallet does not cover this order. Choose another payment method for the remaining amount.');
  }
  if (awaitingPayment && !(finalTotal > 0)) {
    throw new CheckoutRejectedError('Nothing is left to pay online for this order. Choose wallet to place it.');
  }
  if (awaitingPayment && Math.round(finalTotal * 100) < RAZORPAY_MIN_PAISE) throw new CheckoutRejectedError(ONLINE_MIN_MESSAGE);

  const order = await prisma.$transaction(async (tx) => {
    // Claim the freebie atomically (conditional stock decrement). If we win a
    // unit, build the ₹0 gift line + record the rule id on the order so we can
    // restore stock on cancel/removal. If the last unit was lost to a race,
    // freebieLine is null and the order simply ships without a gift.
    const freebieLine = qualifyingFreebie ? await grantFreebieTx(tx, qualifyingFreebie) : null;
    const grantedFreebieRuleId = freebieLine ? qualifyingFreebie!.ruleId : null;

    const itemCreates = lines.map((l) => ({
      name: l.name,
      unitPrice: l.unitPrice as any,
      quantity: l.quantity,
      notes: l.notes,
      menuItemId: l.menuItemId,
      comboId: l.comboId,
      selectedVariantName: l.selectedVariantName ?? null,
      modifiersSummary: l.modifiersSummary ?? null
    }));
    if (freebieLine) {
      itemCreates.push({
        name: freebieLine.name,
        unitPrice: freebieLine.unitPrice as any,
        quantity: freebieLine.quantity,
        notes: undefined,
        menuItemId: freebieLine.menuItemId,
        comboId: undefined,
        isFreebie: true
      } as any);
    }

    const o = await tx.order.create({
      data: {
        code: genOrderCode(),
        clientRequestId: input.clientRequestId,
        source: input.phone ? OrderSource.PHONE : OrderSource.ONLINE,
        branchId: branch.id,
        customerId: input.customerId,
        addressId: address?.id ?? null,
        status: awaitingPayment ? OrderStatus.PAYMENT_PENDING : OrderStatus.RECEIVED,
        subtotal: priced.subtotal as any,
        taxAmount: priced.taxAmount as any,
        deliveryFee: priced.deliveryFee as any,
        packagingFee: priced.packagingFee as any,
        discountAmount: finalDiscount as any,
        walletApplied: priced.walletApplied as any,
        loyaltyApplied: priced.loyaltyApplied as any,
        signupBonusApplied: priced.signupBonusApplied as any,
        total: finalTotal as any,
        paymentMethod: input.paymentMethod,
        customerNotes: input.customerNotes,
        // DELIVERY → delivery OTP. PICKUP → pickup handover code. DINE_IN → neither.
        deliveryOtp: fulfillmentType === FulfillmentType.DELIVERY ? genDeliveryOtp() : null,
        pickupCode: fulfillmentType === FulfillmentType.PICKUP ? genDeliveryOtp() : null,
        fulfillmentType,
        scheduledFor: scheduledFor,
        reservationId: reservation?.id ?? null,
        reservationDepositApplied: reservationDepositApplied as any,
        freebieRuleId: grantedFreebieRuleId,
        items: { create: itemCreates },
        statusEvents: {
          create: [{
            status: awaitingPayment ? OrderStatus.PAYMENT_PENDING : OrderStatus.RECEIVED,
            actorId: input.phone?.staffId,
            note: input.phone ? 'Taken by phone, waiting for payment' : directUpiAwaitingBank ? 'Awaiting bank-verified Flavrly PG payment' : awaitingPayment ? 'Awaiting online payment' : 'Placed by customer'
          }]
        }
      }
    });
    // Mark the reservation redeemed + seated within the same transaction so two
    // concurrent checkouts can't both claim the same table booking.
    if (reservation) {
      await tx.reservation.update({
        where: { id: reservation.id },
        data: { status: 'SEATED' }
      });
    }
    // P1-10: consume the legacy coupon only when pricing actually applied it (min order met, >₹0).
    if (coupon && priced.couponApplied) {
      // The coupon's share of the combined discount: subtract the sum of
      // offer amounts so we don't double-count when both paths fire on the
      // same order. Bounded at 0 since discount is capped at subtotal.
      const offersTotal = priced.offerBreakdown.reduce((s, o) => s + o.amountOff, 0);
      const couponAmount = Math.max(0, priced.discountAmount - offersTotal);
      // H19: enforce Coupon.perUserLimit, which the order path never checked
      // (CouponRedemption is unique only on orderId, so there is no DB backstop,
      // letting one customer redeem a legacy coupon unlimited times). Lock the
      // coupon row FOR UPDATE so concurrent checkouts by the same user serialize,
      // then count this user's prior redemptions.
      await lockCustomer(tx, input.customerId);
      if (coupon.firstOrderOnly) {
        await assertFirstOrder(tx, input.customerId, o.id).catch((e) => {
          throw e instanceof Error && e.constructor === Error ? new CheckoutRejectedError(e.message) : e;
        });
      }
      await tx.$executeRaw`SELECT "id" FROM "Coupon" WHERE "id" = ${coupon.id} FOR UPDATE`;
      const priorForUser = await tx.couponRedemption.count({ where: { couponId: coupon.id, userId: input.customerId } });
      if (priorForUser >= coupon.perUserLimit) {
        throw new CheckoutRejectedError('You have already used this coupon the maximum number of times.');
      }
      await tx.couponRedemption.create({
        data: { couponId: coupon.id, orderId: o.id, userId: input.customerId, amountOff: couponAmount as any }
      });
      // H18: increment usedCount atomically with the limit check. The eligibility
      // read at :312 happened outside this transaction, so N concurrent checkouts
      // on a 1-use code could all pass it. This conditional UPDATE only succeeds
      // while usedCount is still below the limit (or the limit is null); if it
      // affects no row the code is exhausted and we abort the order.
      const bumped = await tx.$executeRaw`
        UPDATE "Coupon" SET "usedCount" = "usedCount" + 1
        WHERE "id" = ${coupon.id}
          AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")`;
      if (bumped === 0) {
        throw new CheckoutRejectedError('This coupon has reached its usage limit.');
      }
    }
    // Offer-engine redemptions: one row per winning offer. Audit logs fire
    // after the txn commits (audit() is best-effort and must not roll us back).
    for (const w of offerWinners) {
      await recordRedemption(tx, w.id, o.id, input.customerId, w.amountOff, w.breakdown, 'ONLINE').catch((e) => {
        // Its own refusals (used up, first order only) are plain Errors for the customer; database errors are not.
        throw e instanceof Error && e.constructor === Error ? new CheckoutRejectedError(e.message) : e;
      });
    }
    // Signup-bonus pending hold — inside the same transaction so we can't
    // double-claim. The bonus moves from `pendingAmount` to `usedAmount` once
    // the order transitions to DELIVERED (or is restored on cancel/refund).
    if (priced.signupBonusApplied > 0) {
      await holdSignupBonusForOrder(tx, input.customerId, o.id, priced.signupBonusApplied);
    }
    // P0-2: conditional debits — a concurrent checkout that would overspend aborts this transaction
    // (no order row, nothing debited) instead of driving the balance negative.
    await debitWalletForOrder(tx, input.customerId, o.id, priced.walletApplied);
    await redeemPointsForOrder(tx, input.customerId, o.id, Math.round(priced.loyaltyApplied)); // 1pt = ₹1
    // Novaryq POS outbox: a COD/wallet order is RECEIVED at placement (no-op unless enabled + branch linked).
    if (!awaitingPayment) await enqueueNovaryqPush(tx, o.id, branch.id);
    await input.phone?.save(tx, o.id);
    return o;
  });

  // Realtime: surface to admin/kitchen. Also fan out to the group channel so a
  // parent restaurant's unified board receives orders from every child. The
  // root is the restaurant's parent when it's a child, else itself (so a solo
  // restaurant's group channel is simply its own id — no behaviour change).
  // Do not place an unpaid Flavrly PG order on the kitchen/admin work queue.
  // The server-side verified capture transition will publish RECEIVED later.
  if (!awaitingPayment) {
    publish(`branch:${branch.id}:orders`, { kind: 'order:new', orderId: order.id, branchId: branch.id });
    const groupRootId = branchWithRestaurant?.restaurant?.parentId ?? branch.restaurantId;
    publish(groupOrderChannel(groupRootId), { kind: 'order:new', orderId: order.id, branchId: branch.id });
    void alertStaffOfNewOrder(order.id);
  }
  publish(`order:${order.id}`, { kind: 'status', orderId: order.id, status: awaitingPayment ? 'PAYMENT_PENDING' : 'RECEIVED', at: new Date().toISOString() });

  // Audit each applied offer. audit() is best-effort and never throws — we
  // intentionally fire these AFTER the order txn commits so a log failure
  // can't roll back a paid order.
  for (const w of offerWinners) {
    await audit('offer.applied', {
      actorId: input.phone?.staffId ?? input.customerId,
      restaurantId: branch.restaurantId,
      entityType: 'Offer',
      entityId: w.id,
      before: null,
      after: { offerId: w.id, amountOff: w.amountOff, breakdown: w.breakdown }
    });
  }
  // Audit each happy-hour rule that locked a discounted price on this order.
  // We snapshot original + effective prices so any post-hoc dispute can show
  // exactly what the customer paid and which rule rewrote the price.
  for (const hh of hhAppliedByLine) {
    await audit('happyhour.applied', {
      actorId: input.phone?.staffId ?? input.customerId,
      restaurantId: branch.restaurantId,
      entityType: 'HappyHourRule',
      entityId: hh.ruleId,
      before: null,
      after: {
        orderId: order.id,
        ruleId: hh.ruleId,
        ruleName: hh.ruleName,
        originalPrice: hh.originalPrice,
        effectivePrice: hh.effectivePrice,
        quantity: hh.quantity,
        savedPerUnit: clampTwo(hh.originalPrice - hh.effectivePrice),
        totalSaved: clampTwo((hh.originalPrice - hh.effectivePrice) * hh.quantity)
      }
    });
  }

  // The caller pays from the link, whenever they open it.
  if (input.phone) return { order, payment: null };

  // Customer ack. Notification failures must not roll back the order — the
  // order has already been committed above and the customer's payment intent
  // depends on the response landing successfully.
  const customer = await prisma.user.findUnique({ where: { id: input.customerId } });
  const sendPlacedSms = async () => {
    if (!customer?.phone) return;
    await notify.sms({
      to: customer.phone,
      userId: customer.id,
      template: 'order.placed',
      restaurantId: branch.restaurantId,
      body: directUpiAwaitingBank
        ? `${brand.name}: Order ${order.code} is awaiting payment verification. Please do not pay again while confirmation is pending.`
        : `${brand.name}: Order ${order.code} received. We'll start cooking once accepted.`
    }).catch((e) => log.error({ err: (e as Error).message, orderId: order.id }, 'order.placed sms failed'));
  };
  // Online orders: no "received" SMS before payment — the capture transition to RECEIVED notifies.
  // Flavrly PG: the "awaiting verification" SMS only makes sense once a payment session exists.
  if (!awaitingPayment) await sendPlacedSms();

  // Kick off the gateway checkout for online methods (Razorpay / PhonePe).
  // Amount is `finalTotal` — for dine-in this is after the reservation discount
  // + deposit credit, so the customer pays the right reduced amount.
  if (isOnlineMethod(input.paymentMethod)) {
    // The order is already committed, so a gateway outage must not lose it. We
    // return the order with no payment session and a machine-readable reason;
    // the client sends the customer to order tracking, where "Pay now"
    // (POST /api/orders/[id]/pay) mints a fresh session.
    try {
      const session = await startOnlinePayment(order.id, {
        method: input.paymentMethod,
        amount: finalTotal,
        ...(input.paymentRail === 'youpi' ? { rail: 'youpi' as const } : {})
      });
      // Online orders are auto-accepted (if the restaurant opts in) only AFTER
      // payment is captured — that happens in the webhook/reconcile path, not
      // here, because the order isn't paid yet.
      if (directUpiAwaitingBank) await sendPlacedSms();
      return { order, payment: session };
    } catch (e) {
      log.error(
        { err: (e as Error).message, orderId: order.id, method: input.paymentMethod },
        'order placed but gateway checkout could not be opened'
      );
      return { order, payment: null, paymentError: (e as Error).message };
    }
  } else {
    // COD: the rider collects finalTotal. WALLET (₹0 left, checked above): the only money taken is
    // the wallet debit, so the CAPTURED row records exactly that amount (never finalTotal).
    const isWallet = input.paymentMethod === PaymentMethod.WALLET;
    if (!isWallet || priced.walletApplied > 0) {
      await prisma.payment.create({
        data: {
          orderId: order.id,
          method: input.paymentMethod,
          status: isWallet ? PaymentStatus.CAPTURED : PaymentStatus.PENDING,
          amount: (isWallet ? priced.walletApplied : finalTotal) as any,
          currency: 'INR',
          providerName: isWallet ? 'wallet' : 'cod'
        }
      });
    }
    // ── Auto-accept ──────────────────────────────────────────────────────────
    // COD / wallet orders are confirmed at placement (no pending payment gate),
    // so if the restaurant has autoAcceptOrders on, move RECEIVED → ACCEPTED
    // immediately. Best-effort: a transition failure must not fail the order
    // (the order is already committed; the worst case is it sits in the kitchen
    // "New" column awaiting a manual accept). Fire-and-forget.
    await maybeAutoAccept(order.id, branch.restaurantId).catch((e) =>
      log.error({ err: (e as Error).message, orderId: order.id }, 'auto-accept failed')
    );
    return { order, payment: null };
  }
}

/**
 * If the restaurant has `autoAcceptOrders` enabled, transition a freshly-placed
 * RECEIVED order straight to ACCEPTED. Used by the COD/wallet placement path
 * and by the payment-capture path for Razorpay orders. Idempotent + safe — only
 * acts when the order is still RECEIVED.
 */
export async function maybeAutoAccept(orderId: string, restaurantId: string, actorId?: string): Promise<void> {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: { autoAcceptOrders: true }
  });
  if (!restaurant?.autoAcceptOrders) return;
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { status: true } });
  if (order?.status !== OrderStatus.RECEIVED) return;
  await transitionOrder(orderId, OrderStatus.ACCEPTED, {
    actorId,
    note: 'Auto-accepted (restaurant setting)'
  });
}

const isUnpaidStatus = (s: OrderStatus) => s === OrderStatus.PAYMENT_PENDING || s === OrderStatus.PAYMENT_FAILED;

/** Refreshes the phone orders screen of the branch and of its group. */
export function publishPhoneOrder(id: string, branchId: string, groupRootId: string): void {
  for (const channel of [`branch:${branchId}:orders`, groupOrderChannel(groupRootId)]) publish(channel, { kind: 'phone-order.updated', id, branchId });
}

/** Tell the restaurant about a new order, only the first time it reaches the kitchen. Never throws. */
async function alertStaffOfNewOrder(orderId: string): Promise<void> {
  try {
    const arrivals = await prisma.orderStatusEvent.count({ where: { orderId, status: OrderStatus.RECEIVED } });
    if (arrivals === 1) await pushNewOrderToStaff(orderId);
  } catch (e) {
    log.error({ err: (e as Error).message, orderId }, 'new-order staff alert failed');
  }
}

export async function transitionOrder(
  orderId: string,
  next: OrderStatus,
  opts: {
    actorId?: string;
    note?: string;
    scopeRestaurantId?: string;
    /** The status the caller decided on. If the order has moved since, nothing happens and this throws. */
    from?: OrderStatus;
    /** Set ONLY by pg/fulfillment.ts after a bank-verified allocation (D3/D6). */
    pgRelease?: boolean;
    /** Dispatch-telemetry source for the OrderEvent row (default: ADMIN when an actor is known, else SYSTEM). */
    eventSource?: OrderEventSource;
    /** Rider deliver route runs incentives itself (to show unlocked bonuses). */
    skipRiderIncentives?: boolean;
    /** Minutes the kitchen chose for the food. Used only by the step that starts cooking; default: the prediction. */
    prepMinutes?: number;
    /** Restaurant finishing or cancelling a delivery itself: refuse if a rider has the order. */
    noActiveRider?: boolean;
    /** Why a phone order closes; saved together with the cancellation. */
    phoneClosed?: PhoneOrderClosedReason;
  } = {}
) {
  // C12: when an untrusted (tenant-admin) caller passes scopeRestaurantId, the
  // lookup is constrained to that restaurant so a cross-tenant id throws rather
  // than transitioning another tenant's order. System callers (rider app,
  // sweeps, reconciler) omit it and keep the unscoped lookup.
  const order = await prisma.order.findFirstOrThrow({
    where: opts.scopeRestaurantId ? { id: orderId, branch: { restaurantId: opts.scopeRestaurantId } } : { id: orderId },
    include: { customer: true, phoneOrder: { select: { id: true } }, branch: { select: { restaurantId: true, restaurant: { select: { parentId: true } } } } }
  });
  if (opts.from && order.status !== opts.from) {
    throw new OrderTransitionError(`Order is ${order.status}, no longer ${opts.from}`);
  }
  // Idempotent: a double-click or replay that targets the current state is a no-op success.
  if (order.status === next) return order;
  // The food was delivered and stays delivered while a refund is on its way or only partial: the Refund
  // rows hold that progress. Moving the status would drop the order from the restaurant's settlement.
  if (order.status === OrderStatus.DELIVERED && (next === OrderStatus.REFUND_PENDING || next === OrderStatus.REFUND_INITIATED)) return order;
  if (!ALLOWED_NEXT[order.status].includes(next)) {
    throw new OrderTransitionError(`Cannot transition ${order.status} → ${next}`);
  }
  // Flavrly PG: an unpaid direct-UPI order reaches the kitchen only through the
  // bank-verified release handler, never via an admin/manual or legacy path.
  if (
    next === OrderStatus.RECEIVED &&
    (order.status === OrderStatus.PAYMENT_PENDING || order.status === OrderStatus.PAYMENT_FAILED) &&
    !opts.pgRelease &&
    (await prisma.payment.count({ where: { orderId, providerName: 'youpi' } })) > 0
  ) {
    throw new OrderTransitionError('Flavrly PG orders are released only after bank-verified payment.');
  }
  const stamp: Partial<Record<keyof typeof Prisma.OrderScalarFieldEnum, Date>> = {};
  switch (next) {
    case 'ACCEPTED':         stamp.acceptedAt = new Date(); break;
    case 'PREPARING':        stamp.preparingAt = new Date(); break;
    case 'READY':            stamp.readyAt = new Date(); break;
    case 'OUT_FOR_DELIVERY': stamp.outForDeliveryAt = new Date(); break;
    case 'PICKED_UP':        stamp.outForDeliveryAt ??= new Date(); break;
    case 'DELIVERED':        stamp.deliveredAt = new Date(); break;
    case 'CANCELLED':
    case 'CANCELLED_BY_CUSTOMER':
    case 'CANCELLED_BY_RESTAURANT':
    case 'CANCELLED_BY_ADMIN':
      stamp.cancelledAt = new Date(); break;
  }
  if (next === cookingStartsAt(order)) {
    // Never blocks the step: without a prediction the customer just sees no time.
    const minutes = opts.prepMinutes ?? (await predictPrepMinutes(orderId).then((p) => prepChoice(p.minutes)).catch((e) => {
      log.error({ err: (e as Error).message, orderId }, 'prep time prediction failed');
      return null;
    }));
    const startedAt = stamp.acceptedAt ?? stamp.preparingAt;
    if (minutes && startedAt) stamp.estimatedReadyAt = new Date(startedAt.getTime() + minutes * 60_000);
  }

  // If THIS transition is what flips a rider's assignment to DELIVERED, capture
  // the riderId so we can advance incentive progress after the txn commits.
  let forceDeliveredRiderId: string | null = null;
  let releasedRiderId: string | null = null;

  const updated = await prisma.$transaction(async (tx) => {
    // H8: single-winner write. The status was validated from a read OUTSIDE the
    // transaction; two concurrent → DELIVERED transitions would both pass that
    // check and both credit loyalty. Guard the write on the status we validated
    // and abort if another transition already moved the order (count === 0), so
    // the loyalty/assignment side-effects below run at most once.
    const guard = await tx.order.updateMany({
      where: { id: orderId, status: order.status },
      data: { status: next, ...(stamp as any), ...(isCancelStatus(next) ? { cancelReason: opts.note, cancelledBy: opts.actorId } : {}) }
    });
    if (guard.count === 0) {
      throw new OrderTransitionError('Order was changed concurrently; please retry.');
    }
    if (opts.noActiveRider) {
      const taken = await tx.riderAssignment.findUnique({ where: { orderId }, select: { status: true } });
      if (taken && RIDER_ACTIVE_ASSIGNMENT.includes(taken.status)) {
        throw new OrderTransitionError('A rider has just taken this order. Refresh to see the latest status.');
      }
    }
    await tx.orderStatusEvent.create({ data: { orderId, status: next, actorId: opts.actorId, note: opts.note } });
    // Flavrly PG (P1-7 / P1-10): close payable attempts; give back wallet/points of a never-paid PG order.
    if (isCancelStatus(next)) {
      await settlePgOrderOnCancel(tx, orderId, order.status);
      // P0-3 / P1-10: wallet, points (if nothing was captured), coupon and offer usage come back.
      await releaseOrderBenefitsOnCancel(tx, orderId);
      // The table booking (and its deposit) can be used for another order.
      if (order.reservationId) {
        await tx.order.update({ where: { id: orderId }, data: { reservationId: null } });
        await tx.reservation.updateMany({ where: { id: order.reservationId, status: 'SEATED' }, data: { status: 'CONFIRMED' } });
      }
      // Novaryq POS outbox: cancel a pushed order there too (no-op when never pushed).
      await enqueueNovaryqCancel(tx, orderId);
      if (opts.phoneClosed) await tx.phoneOrder.updateMany({ where: { orderId }, data: { closedReason: opts.phoneClosed } });
    }
    // Novaryq POS outbox: a paid online order enters the kitchen (RECEIVED) only now.
    if (next === OrderStatus.RECEIVED) await enqueueNovaryqPush(tx, orderId, order.branchId);
    // Novaryq POS outbox: a delivered / handed-over order is closed there too (no-op when never pushed).
    if (next === OrderStatus.DELIVERED) await enqueueNovaryqComplete(tx, orderId);
    if (next === OrderStatus.REFUNDED) await takeBackEarnedPoints(tx, orderId);
    if (next === OrderStatus.DELIVERED) {
      // Earn loyalty (rate shared with customer copy: src/lib/loyalty.ts)
      const account = await tx.loyaltyAccount.upsert({ where: { userId: order.customerId }, update: {}, create: { userId: order.customerId } });
      const points = loyaltyPointsForSubtotal(Number(order.subtotal));
      if (points > 0) {
        await tx.loyaltyAccount.update({ where: { id: account.id }, data: { pointsBalance: { increment: points }, lifetimeEarn: { increment: points } } });
        await tx.loyaltyTransaction.create({ data: { accountId: account.id, orderId, type: 'EARN', points } });
      }
      // P0-2: this transaction is the SINGLE place a rider assignment becomes
      // DELIVERED — for the rider's own deliver route and for admin/system
      // force-deliveries alike. Flip it conditionally (single winner), then in
      // the same txn: free the load slot, count the delivery, credit the
      // assignment's earnings (without any tip) and mark COD cash as collected.
      const a = await tx.riderAssignment.findUnique({ where: { orderId } });
      if (a && RIDER_ACTIVE_ASSIGNMENT.includes(a.status)) {
        const deliveredAt = new Date();
        const flipped = await tx.riderAssignment.updateMany({
          where: { id: a.id, status: a.status },
          data: { status: AssignmentStatus.DELIVERED, deliveredAt }
        });
        if (flipped.count === 1) {
          await tx.riderProfile.update({
            where: { id: a.riderId },
            data: {
              totalDeliveries: { increment: 1 },
              totalEarnings: { increment: a.earningsAmt.minus(a.tipAmt) } // an old tip was never charged to the customer
            }
          });
          const extra = await addDeliveryExtras(tx, a, deliveredAt);
          if (extra > 0) await tx.riderProfile.update({ where: { id: a.riderId }, data: { totalEarnings: { increment: extra } } });
          await tx.riderProfile.updateMany({
            where: { id: a.riderId, currentLoad: { gt: 0 } },
            data: { currentLoad: { decrement: 1 } }
          });
          await markCodCollectedOnDelivery(tx, orderId);
          forceDeliveredRiderId = a.riderId;
        }
      } else if (order.fulfillmentType === FulfillmentType.DELIVERY) {
        // Delivered by the restaurant, which took the cash. Settlement reads "no cash record" as exactly that;
        // a WAIVED row would mean Flavrly's rider cash was written off.
        await tx.codCollection.deleteMany({ where: { orderId, status: 'PENDING_COLLECTION' } });
      }
    }
    releasedRiderId = await releaseAssignmentOnOrderClose(tx, orderId, next);
    return tx.order.findUniqueOrThrow({ where: { id: orderId } });
  });

  // Advance incentive progress. The rider's deliver route passes
  // skipRiderIncentives and runs this itself so it can show the rider which
  // bonuses they just unlocked. Best-effort — import lazily to avoid a cycle.
  if (forceDeliveredRiderId && !opts.skipRiderIncentives) {
    try {
      const { applyIncentivesForDelivery } = await import('./rider-payments');
      await applyIncentivesForDelivery(forceDeliveredRiderId);
    } catch {
      /* incentives must never break a transition */
    }
  }

  if (releasedRiderId) {
    publish(`rider:${releasedRiderId}`, { kind: 'status', orderId, status: next, at: new Date().toISOString() });
    // The rider who reported the failed delivery knows already.
    if (opts.eventSource !== 'RIDER') void sendOrderLostPush(releasedRiderId, orderId, order.code, 'closed');
  }
  publish(`order:${orderId}`, { kind: 'status', orderId, status: next, at: new Date().toISOString(), estimatedReadyAt: updated.estimatedReadyAt });
  publish(`branch:${order.branchId}:orders`, { kind: 'status', orderId, status: next, at: new Date().toISOString() });
  // Mirror the status change to the group channel for the parent's unified board.
  const transRootId = order.branch.restaurant?.parentId ?? order.branch.restaurantId;
  // A paid online order enters the kitchen queue only now: announce it like placeOrder does for COD.
  if (next === OrderStatus.RECEIVED && (order.status === OrderStatus.PAYMENT_PENDING || order.status === OrderStatus.PAYMENT_FAILED)) {
    publish(`branch:${order.branchId}:orders`, { kind: 'order:new', orderId, branchId: order.branchId });
    publish(groupOrderChannel(transRootId), { kind: 'order:new', orderId, branchId: order.branchId });
  }
  publish(groupOrderChannel(transRootId), { kind: 'status', orderId, status: next, at: new Date().toISOString() });
  if (order.phoneOrder) publishPhoneOrder(order.phoneOrder.id, order.branchId, transRootId);
  if (next === OrderStatus.RECEIVED) void alertStaffOfNewOrder(orderId);
  // OUT_FOR_DELIVERY → send the customer their delivery OTP via SMS so they
  // can hand it to the rider at the door. Fire-and-forget: a notification
  // failure must never roll back or block the transition. The previous-state
  // guard is implicit — transitionOrder early-returns when status === next.
  if (next === OrderStatus.OUT_FOR_DELIVERY && order.fulfillmentType === FulfillmentType.DELIVERY) {
    sendDeliveryOtpSms(orderId).catch(() => {});
  }
  // When a DELIVERY order is ready, push to the platform-wide rider pool. PICKUP
  // and DINE_IN orders never need a rider — they're collected/served in-house —
  // so we skip all rider dispatch for them. A READY pickup order just waits at
  // the counter for the customer to collect (with their pickupCode).
  // Dispatch telemetry: append the milestone (never throws), and on ACCEPTED
  // build the prep prediction / JIT release plan for DELIVERY orders.
  const telemetry = await import('./dispatch/hooks').catch(() => null);
  await telemetry?.onOrderTransition({
    orderId,
    next,
    fulfillmentType: order.fulfillmentType,
    source: opts.eventSource ?? (opts.actorId ? OrderEventSource.ADMIN : OrderEventSource.SYSTEM),
    actorId: opts.actorId ?? null,
    note: opts.note ?? null,
  });
  if (next === OrderStatus.READY && order.fulfillmentType === FulfillmentType.DELIVERY) {
    publish('rider:pool', { kind: 'order:new', orderId, branchId: order.branchId });
    // JIT may already have offered this order to riders before the food was
    // ready (and a rider may already hold it). Don't push or batch-invite twice.
    const ready = (await telemetry?.onFoodReady(orderId)) ?? { alreadyNotified: false };
    const assigned = (await telemetry?.hasAssignment(orderId)) ?? false;
    // Push-notify online riders who have a registered device token. Best-effort
    // — a push failure must never roll back or block the transition.
    if (!assigned && !ready.alreadyNotified) notifyRidersOfNewOrder(orderId).catch(() => {});
    // Batch-dispatch: if free rider capacity is tight, offer this order as an
    // append-to-route invitation to OUT_FOR_DELIVERY riders nearby. The engine
    // self-gates on capacity (returns {invited:0} when there are enough free
    // riders), so it's safe to call on every READY transition. Fire-and-forget.
    if (!assigned) maybeOfferAsBatch(orderId).catch(() => {});
  }
  // Challenge progress refresh fires AFTER the order transition commits so a
  // challenge-update failure never rolls back a delivered order. The function
  // is idempotent — safe to retry from a queue if we add one later.
  if (next === OrderStatus.DELIVERED) {
    await refreshChallengeProgressForOrder(orderId).catch((e) =>
      log.error({ err: (e as Error).message, orderId }, 'challenge progress refresh failed')
    );
    // Commit any signup-bonus hold against this order — moves the pending
    // amount into `usedAmount` and decrements `remainingOrders`. Idempotent.
    await commitSignupBonusForOrder(orderId).catch((e) =>
      log.error({ err: (e as Error).message, orderId }, 'signup bonus commit failed')
    );
  }
  // Cancellation/refund — restore the signup-bonus hold so the customer can
  // re-use the credit on a future order. Idempotent and reversible-aware
  // (releases pending hold OR reverses a committed credit + restores order count).
  // Flavrly PG prepay orders: PAYMENT_FAILED is revivable (retry / accepted late payment), so the
  // signup bonus and freebie stay held until a terminal cancel (pg/order-state.ts). Other rails unchanged.
  const holdPgBenefits = next === OrderStatus.PAYMENT_FAILED && (await isPgPrepayOrder(orderId));
  if (
    !holdPgBenefits &&
    (next === OrderStatus.CANCELLED ||
      next === OrderStatus.CANCELLED_BY_CUSTOMER ||
      next === OrderStatus.CANCELLED_BY_RESTAURANT ||
      next === OrderStatus.CANCELLED_BY_ADMIN ||
      next === OrderStatus.REFUNDED ||
      next === OrderStatus.PAYMENT_FAILED)
  ) {
    await restoreSignupBonusForOrder(orderId).catch((e) =>
      log.error({ err: (e as Error).message, orderId }, 'signup bonus restore failed')
    );
    // Restore freebie stock so the gift becomes available to another order.
    // H9: idempotent — passes orderId so a cancel-then-refund restores once.
    if (order.freebieRuleId) {
      await restoreFreebieStock(orderId, order.freebieRuleId).catch((e) =>
        log.error({ err: (e as Error).message, orderId, ruleId: order.freebieRuleId }, 'freebie stock restore failed')
      );
    }
  }
  // A caller who never paid hears nothing when the link ends or the order changes.
  const quiet = order.source === OrderSource.PHONE && isUnpaidStatus(order.status) && (next === OrderStatus.PAYMENT_FAILED || isCancelStatus(next));
  if (order.customer?.phone && !quiet) {
    await notify.sms({
      to: order.customer.phone,
      userId: order.customer.id,
      template: `order.${next.toLowerCase()}`,
      restaurantId: order.branch.restaurantId,
      body: `${brand.name}: Order ${order.code} — ${STATUS_LABELS[next]}.`
    }).catch((e) => log.error({ err: (e as Error).message, orderId, next }, 'order status sms failed'));
  }
  if (order.customer?.id && !quiet) {
    await pushOrderMilestone({ orderId, code: order.code, customerId: order.customer.id, status: next, fulfillmentType: order.fulfillmentType, readyAt: updated.estimatedReadyAt });
    if (next === OrderStatus.DELIVERED) {
      await requestFeedbackOnDelivered({
        orderId,
        code: order.code,
        customerId: order.customer.id,
        phone: order.customer.phone,
        restaurantId: order.branch.restaurantId,
        feedbackRequestedAt: (order as { feedbackRequestedAt?: Date | null }).feedbackRequestedAt ?? null
      });
    }
  }
  log.info({ orderId, next }, 'order transitioned');
  return updated;
}
