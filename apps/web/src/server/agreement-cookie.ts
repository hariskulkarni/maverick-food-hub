import { cookies } from 'next/headers';
import { RIDER_AGREEMENT, RIDER_AGREEMENT_APPROVED } from '@/lib/rider-consent';

/** Holds the version of the rider agreement accepted in this browser. */
export const AGREEMENT_COOKIE = 'flavrly_rider_agreement';

/** True when the rider app may be downloaded here. A new version of the text has to be accepted again. */
export const mayDownloadRiderApp = (accepted: string | undefined) =>
  !RIDER_AGREEMENT_APPROVED || accepted === RIDER_AGREEMENT.version;

export const riderAgreementAccepted = async () => mayDownloadRiderApp((await cookies()).get(AGREEMENT_COOKIE)?.value);
