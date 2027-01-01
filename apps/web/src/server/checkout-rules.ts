/**
 * Rules placeOrder and the checkout quote must share, so that what the customer sees is what is charged.
 */
import { hasMapPosition } from '@/lib/geo/place';
import { routeDistance } from './geo/routing';
import type { PickResult } from './offers';
import { pricing, type OfferReward, type PricingInputs } from './pricing';
import { clampTwo } from '@/lib/utils';

type Winner = PickResult['winners'][number];

const reward = (w: Winner) => ({ id: w.offer.id, name: w.offer.name, amountOff: w.result.amountOff, breakdown: w.result.breakdown }) satisfies OfferReward;

/**
 * Which discounts apply together. Offers combine only when every one of them is marked stackable.
 * Legacy coupons have no such mark, so a coupon is never combined with an offer. Otherwise the customer
 * gets the single choice worth most; on a tie, the code they typed.
 */
export function chooseDiscounts<C extends NonNullable<PricingInputs['coupon']>>(d: {
  subtotal: number;
  auto: Winner[];
  typed: Winner | null;
  coupon: C | null;
  /** What delivery costs without any discount: a free-delivery reward is worth this much. */
  deliveryFee?: number;
}): { offers: ReturnType<typeof reward>[]; coupon: C | null } {
  const typed = d.typed && !d.auto.some((w) => w.offer.id === d.typed!.offer.id) ? d.typed : null;
  const fee = d.deliveryFee ?? 0;
  const worth = (offers: Winner[], coupon: C | null = null) => {
    const p = pricing({
      lines: [{ unitPrice: d.subtotal, quantity: 1 }], taxRatePct: 0, baseDeliveryFee: fee, perKmDeliveryFee: 0,
      offers: offers.map(reward), coupon,
    });
    return clampTwo(p.discountAmount + fee - p.deliveryFee);
  };

  let offers = d.auto;
  if (typed) {
    if ([...d.auto, typed].every((w) => w.offer.stackable)) offers = [...d.auto, typed];
    else if (worth([typed]) >= worth(d.auto)) offers = [typed];
  }
  const couponWorth = d.coupon ? worth([], d.coupon) : 0;
  if (couponWorth > 0 && couponWorth >= worth(offers)) return { offers: [], coupon: d.coupon };
  // Together never more than the food: the rows shown and the redemptions stored add up to the discount.
  let left = d.subtotal;
  return {
    offers: offers.map(reward).flatMap((o) => {
      if (o.breakdown.type === 'FREE_DELIVERY') return [o];
      const amountOff = clampTwo(Math.min(o.amountOff, left));
      left -= amountOff;
      return amountOff > 0 ? [{ ...o, amountOff }] : [];
    }),
    coupon: null,
  };
}

export const PIN_REQUIRED = 'Please set this address on the map. We need its location to check that we deliver there and to work out the delivery fee.';

export const OUT_OF_RANGE = 'This address is outside our delivery area.';

export const BRANCH_NOT_ON_MAP = 'This restaurant cannot deliver yet, because its location is not set on the map. If it offers pickup, you can choose that.';

/**
 * For a branch without delivery zones: why it does not deliver to this address, or null when it does.
 * A branch with no map position cannot be measured, so it delivers nowhere.
 */
export async function radiusRefusal(
  branch: { latitude: number | null; longitude: number | null; serviceRadiusKm: number },
  address: { latitude: number | null; longitude: number | null },
): Promise<string | null> {
  if (!hasMapPosition(branch)) return BRANCH_NOT_ON_MAP;
  if (!hasMapPosition(address)) return PIN_REQUIRED;
  const { distanceKm } = await routeDistance({ lat: branch.latitude, lng: branch.longitude }, { lat: address.latitude, lng: address.longitude });
  return distanceKm > branch.serviceRadiusKm ? OUT_OF_RANGE : null;
}
