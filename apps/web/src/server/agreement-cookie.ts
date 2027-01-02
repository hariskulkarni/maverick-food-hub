import { cookies } from 'next/headers';
import { agreementMissing } from '@/lib/rider-consent';
import { getRiderPortalState } from './rider-portal';

/** Holds the version of the rider agreement accepted in this browser. */
export const AGREEMENT_COOKIE = 'flavrly_rider_agreement';

/**
 * True when the rider app may be downloaded here: accepted in this browser, or by the rider who is signed in.
 * A new version of the text has to be accepted again.
 */
export async function riderAgreementAccepted(): Promise<boolean> {
  if (!agreementMissing((await cookies()).get(AGREEMENT_COOKIE)?.value)) return true;
  const s = await getRiderPortalState();
  return s.state === 'ok' && !agreementMissing(s.rider.agreementVersion);
}
