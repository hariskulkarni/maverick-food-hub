import { validateFssai } from '@/lib/onboarding/validators';
import { licenseStatus } from '@/server/food-license';

/** The FSSAI number as customers may see it, or null when it is missing, malformed or expired. */
export function publicFssai(number: string | null | undefined, expiresOn: Date | string | null | undefined, now = new Date()): string | null {
  if (validateFssai(number)) return null;
  if (licenseStatus(expiresOn, true, now).state === 'expired') return null;
  return number!.replace(/\s+/g, '');
}
