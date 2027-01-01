/** The rider agreement: from GET /api/rider/consent, with the last copy kept on the phone. */
import { api, type RiderAgreement } from './api';
import { readCache, writeCache } from './training-cache';

const KEY = 'rider_agreement';

/** Null: an older server, or no connection and no copy yet. */
export async function loadAgreement(): Promise<RiderAgreement | null> {
  try {
    const { agreement } = await api.agreement();
    writeCache(KEY, agreement);
    return agreement;
  } catch {
    const copy = (await readCache<RiderAgreement>(KEY))?.data;
    // Who accepted the copy is not known: another rider may have used this phone.
    return copy ? { ...copy, accepted: false, acceptedAt: null } : null;
  }
}
