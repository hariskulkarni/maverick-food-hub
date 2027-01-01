/**
 * Legacy Coupon eligibility (the /admin/coupons model).
 *
 * A coupon is usable for an order at a branch only when:
 *   - it is active,
 *   - validFrom ≤ now (start date) and (validTo unset or > now),
 *   - its usage limit is not exhausted,
 *   - it belongs to the ordering restaurant: a coupon tied to a branch is
 *     valid at any branch of that branch's restaurant; a coupon with no branch
 *     (branchId = null) is platform-wide and valid everywhere.
 *
 * Shared by placeOrder() and the checkout quote so the preview matches the charge.
 */
/** How the coupon screen stores its "First order only" rule: at the start of the description. */
export const FIRST_ORDER_COUPON = '[FIRST_ORDER]';
export const isFirstOrderCoupon = (c: { description?: string | null }) => !!c.description?.startsWith(FIRST_ORDER_COUPON);

/** "After N orders" is stored the same way: "[AFTER:3] Loyalty bonus". Null when the coupon has no such rule. */
export const ordersNeeded = (c: { description?: string | null }): number | null => {
  const n = c.description?.match(/^\[AFTER:(\d+)\]/)?.[1];
  return n ? Number(n) : null;
};

export type LegacyCouponRow = {
  isActive: boolean;
  validFrom: Date | null;
  validTo: Date | null;
  usageLimit: number | null;
  usedCount: number;
  branchId: string | null;
  branch?: { restaurantId: string } | null;
};

/** Why the coupon cannot be used at this restaurant now, for the customer. Null: it can. */
export function couponRefusal(c: LegacyCouponRow, ctx: { restaurantId: string; now?: Date }): string | null {
  const now = ctx.now ?? new Date();
  if (!c.isActive) return 'This code is no longer active.';
  if (c.validFrom && c.validFrom > now) return 'Offer not active yet';
  if (c.validTo && c.validTo <= now) return 'Offer expired';
  if (c.usageLimit && c.usedCount >= c.usageLimit) return 'This offer has been fully claimed';
  if (c.branchId && c.branch?.restaurantId !== ctx.restaurantId) return 'Not valid here';
  return null;
}

export const isLegacyCouponUsable = (c: LegacyCouponRow, ctx: { restaurantId: string; now?: Date }): boolean => couponRefusal(c, ctx) === null;
