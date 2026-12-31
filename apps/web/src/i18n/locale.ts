export const LOCALE_COOKIE = 'flavrly_lang';
export const LOCALES = [
  { code: 'en', name: 'English' },
  { code: 'te', name: 'తెలుగు' },
] as const;
export type Locale = (typeof LOCALES)[number]['code'];
export const asLocale = (v: string | null | undefined): Locale => (v === 'te' ? 'te' : 'en');

/** The dictionaries of the website. `shared` and `server` go with every area, `staff` with admin and platform. */
export type Area = 'customer' | 'admin' | 'platform' | 'rider-web';
export function areaOf(path: string): Area {
  const first = path.split('/')[1];
  if (first === 'admin' || first === 'kitchen') return 'admin';
  if (first === 'platform') return 'platform';
  return first === 'rider' ? 'rider-web' : 'customer';
}
