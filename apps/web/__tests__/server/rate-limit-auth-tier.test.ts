/**
 * Lead item 6: the strict per-IP auth tier (20/min + exponential backoff) is
 * for credential-guessing endpoints. Session-gated platform actions whose URL
 * merely contains "password"/"verify" (super-admin user recovery) use the
 * normal per-IP + per-user limits instead.
 */
import { describe, it, expect } from 'vitest';
import { isAuthRateLimitPath, isPerTabletPath, isSharedIpAuthPath } from '@/server/http/rate-limit-paths';

describe('isAuthRateLimitPath', () => {
  it('credential endpoints are in the strict tier', () => {
    for (const p of ['/api/auth/staff/precheck', '/api/auth/otp', '/api/auth/password/reset', '/api/rider/auth/verify-otp', '/api/account/change-password']) {
      expect(isAuthRateLimitPath(p)).toBe(true);
    }
  });
  it('customer and rider sign-in use the shared-IP tier; staff passwords never do', () => {
    for (const p of ['/api/auth/otp', '/api/auth/otp/test-account', '/api/auth/callback/phone-otp', '/api/auth/callback/msg91-widget', '/api/auth/callback/saved-login', '/api/customer/phone/verify', '/api/rider/auth/verify-otp', '/api/rider/web/session']) {
      expect(isSharedIpAuthPath(p)).toBe(true);
    }
    for (const p of ['/api/auth/staff/precheck', '/api/auth/callback/email-password', '/api/auth/password/reset', '/api/account/change-password', '/api/auth/otpx']) {
      expect(isSharedIpAuthPath(p)).toBe(false);
    }
  });
  it('checking a payment is not a login attempt', () => {
    expect(isAuthRateLimitPath('/api/payments/verify')).toBe(false);
  });
  it('super-admin platform actions are not', () => {
    for (const p of ['/api/platform/users/u1/reset-password', '/api/platform/users/u1/admin', '/api/platform/security/totp/verify', '/api/platform/users/u1/reset-totp']) {
      expect(isAuthRateLimitPath(p)).toBe(false);
    }
  });
  it('only the order alarm of the kitchen tablets is not counted per IP', () => {
    expect(isPerTabletPath('/api/app/kitchen/alerts')).toBe(true);
    for (const p of ['/api/app/kitchen/saved-login', '/api/app/kitchen/alerts/x', '/api/app/admin/alerts']) expect(isPerTabletPath(p)).toBe(false);
  });
});
