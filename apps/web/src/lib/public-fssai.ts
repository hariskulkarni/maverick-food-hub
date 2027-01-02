import { fssaiBlocker } from '@/server/food-license';

/** The FSSAI number as customers may see it, or null when it is missing, malformed, expired, or has neither an end date nor a FoSCoS check. */
export function publicFssai(number: string | null | undefined, expiresOn: Date | string | null | undefined, checkedOn: Date | string | null | undefined, now = new Date()): string | null {
  return fssaiBlocker(number, expiresOn, checkedOn, now) ? null : number!.replace(/\s+/g, '');
}
