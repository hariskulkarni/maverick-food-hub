/**
 * Which /api paths get the middleware's STRICT auth tier (20/min per IP plus
 * exponential backoff). Only credential-guessing surfaces belong here.
 * /api/platform/* is session-gated (SUPER_ADMIN + TOTP), so super-admin
 * account-recovery actions whose URLs contain "password"/"verify"/"totp" use the
 * normal per-IP + per-user limits instead of tripping the brute-force backoff.
 * Dependency-free: imported by the edge middleware.
 */
export function isAuthRateLimitPath(p: string): boolean {
  if (p.startsWith('/api/platform/')) return false;
  // /api/payments/verify checks a payment, not a password: locking it out would strand a customer who just paid.
  if (p.startsWith('/api/payments/')) return false;
  return p.includes('/auth/') || /(login|signin|otp|verify|password|2fa)/i.test(p);
}

/**
 * Auth paths used by customers and riders on mobile data, where thousands of
 * phones share one IP. They get a higher per-IP cap and a short back-off in the
 * middleware. Guessing is stopped in server/otp.ts: a code takes 5 guesses in all,
 * parallel ones included, and the number is then locked for 30 minutes.
 * A saved login is a 256-bit token, which nobody guesses; a kitchen tablet must get back in although a neighbour
 * on its IP is locked out. Staff password, authenticator and reset paths are NOT here.
 */
export function isSharedIpAuthPath(p: string): boolean {
  return /^\/api\/(auth\/(otp|signout|signin\/google|callback\/(phone-otp|msg91-widget|phone-link|google|saved-login))|customer\/phone|rider\/auth|rider\/web)(\/|$)/.test(p);
}

/**
 * Asked every 5 seconds by each kitchen tablet, and many kitchens can share one mobile IP: an order alarm must not go
 * quiet because of the neighbours. The route has its own limits, per tablet and per IP for the signed-out.
 */
export const isPerTabletPath = (p: string): boolean => p === '/api/app/kitchen/alerts';
