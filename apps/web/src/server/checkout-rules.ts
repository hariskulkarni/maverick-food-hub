/**
 * Rules placeOrder and the checkout quote must share, so that what the customer sees is what is charged.
 */
import { routeDistance } from './geo/routing';
import type { PickResult } from './offers';
import { pricing, type OfferReward, type PricingInputs } from './pricing';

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
}): { offers: ReturnType<typeof reward>[]; coupon: C | null } {
  const typed = d.typed && !d.auto.some((w) => w.offer.id === d.typed!.offer.id) ? d.typed : null;
  const worth = (offers: Winner[], coupon: C | null = null) =>
    pricing({
      lines: [{ unitPrice: d.subtotal, quantity: 1 }], taxRatePct: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0,
      offers: offers.map(reward), coupon,
    }).discountAmount;

  let offers = d.auto;
  if (typed) {
    if ([...d.auto, typed].every((w) => w.offer.stackable)) offers = [...d.auto, typed];
    else if (worth([typed]) >= worth(d.auto)) offers = [typed];
  }
  const couponWorth = d.coupon ? worth([], d.coupon) : 0;
  if (couponWorth > 0 && couponWorth >= worth(offers)) return { offers: [], coupon: d.coupon };
  return { offers: offers.map(reward), coupon: null };
}

export const PIN_REQUIRED = 'Please set this address on the map. We need its location to check that we deliver there and to work out the delivery fee.';

export const hasMapPosition = (a: { latitude: number | null; longitude: number | null }) => a.latitude != null && a.longitude != null;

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
  if (branch.latitude == null || branch.longitude == null) return BRANCH_NOT_ON_MAP;
  if (address.latitude == null || address.longitude == null) return PIN_REQUIRED;
  const { distanceKm } = await routeDistance({ lat: branch.latitude, lng: branch.longitude }, { lat: address.latitude, lng: address.longitude });
  return distanceKm > branch.serviceRadiusKm ? OUT_OF_RANGE : null;
}
