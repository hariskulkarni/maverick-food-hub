/**
 * Shared helpers for the restaurant-admin reservations API routes.
 * (route.ts files may only export HTTP handlers — reusables live here.)
 */
export function serialize<T>(obj: T): any {
  return JSON.parse(JSON.stringify(obj));
}
