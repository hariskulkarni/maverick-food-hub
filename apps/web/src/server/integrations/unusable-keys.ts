import type { ProviderKey } from './providers';

/** A restaurant has its own gateway keys, but they cannot be used: its money must not go to another account. */
export class UnusableKeysError extends Error {
  constructor(provider: ProviderKey, readonly ownerRestaurantId: string) {
    super(`${provider} keys of restaurant ${ownerRestaurantId} cannot be used`);
  }
}
