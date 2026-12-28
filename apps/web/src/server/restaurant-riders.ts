/** A rider who already belongs to this restaurant: attached to one of its branches, or dedicated to it. */
export function ridesFor(restaurantId: string) {
  return { OR: [{ dedicatedRestaurantId: restaurantId }, { branch: { restaurantId } }] };
}

/** Same answer whoever the number belongs to, so it reveals nothing about that person. */
export const PHONE_TAKEN_BY_ACCOUNT =
  'That number already has a Flavrly account, so it cannot be added here. Ask the person to use a different mobile number, or contact Flavrly support.';
