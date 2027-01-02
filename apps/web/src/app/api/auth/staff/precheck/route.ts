/**
 * POST /api/auth/staff/precheck  { email, password }
 *
 * Step 1 of the staff + platform-team (see STAFF_TOTP_ROLES) login. Validates the password
 * (never leaking which factor failed), then tells the client whether this
 * account still needs to enrol a Google Authenticator or already has one:
 *   { ok:false }                              → bad credentials / not staff
 *   { ok:false, locked:true, retryAfterSeconds } → too many failures; wait
 *   { ok:false, suspended|closed:true, message } → correct password, blocked account
 *   { ok:false, wrongApp:true, message }     → correct password, but a kitchen login in the admin app, or another login in the kitchen app
 *   { ok:true, status:'change_password' }     → temp password: set a new one
 *                                               via /api/auth/staff/change-password
 *   { ok:true, status:'enroll', qr, secret }  → first-time: scan QR then confirm
 *   { ok:true, status:'totp' }                → enrolled: enter the 6-digit code
 *
 * Returning the QR/secret only AFTER a correct password means an anonymous
 * caller can never trigger or read an enrollment.
 */
import { NextRequest } from 'next/server';
import { Role } from '@prisma/client';
import { isAdminAppAgent, isKitchenAppAgent, NOT_A_KITCHEN_LOGIN } from '@/server/sessions';
import { audit } from '@/server/audit';
import { rateLimit } from '@/server/http/rate-limit';
import { requestMeta } from '@/server/http/client-ip';
import { passwordMatches } from '@/server/auth/password';
import { findUserByEmail, normalizeEmail } from '@/server/user-lookup';
import { getPlatformSecurity, isLockedOut, lockoutRemainingMs, recordLoginFailure } from '@/server/2fa';
import { isStaffTotpRole, isTotpEnrolled, startEnrollment, totpWaitMs } from '@/server/user-totp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'staff-precheck', limit: 20, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  let body: { email?: string; password?: string } = {};
  try { body = (await req.json()) ?? {}; } catch { /* ignore */ }
  const email = normalizeEmail(body.email);
  const meta = requestMeta(req.headers);
  const password = String(body.password ?? '');
  if (!email || !password) return Response.json({ ok: false });

  // F6: this route verifies the password, so it shares the login lockout —
  // otherwise it is a password oracle that sidesteps the email-password gate.
  // The lockout is keyed by email whether or not the account exists (failures
  // are recorded for unknown emails too), so saying "locked, wait N min" leaks
  // nothing and stops a legitimate user from thinking their password is wrong.
  if (await isLockedOut(email, meta.ipAddress)) {
    await audit('auth.login.locked', { ...meta, entityType: 'User', after: { email, via: 'staff.precheck' } }).catch(() => {});
    return Response.json({ ok: false, locked: true, retryAfterSeconds: Math.ceil(await lockoutRemainingMs(email, meta.ipAddress) / 1000) });
  }
  const sec = await getPlatformSecurity().catch(() => ({ lockoutMinutes: undefined }));
  const lockoutMinutes = sec.lockoutMinutes ?? 15;

  const failed = async (reason: string, u: { id: string } | null) => {
    await recordLoginFailure(email, lockoutMinutes, meta.ipAddress);
    await audit('auth.login.failed', { ...meta, actorId: u?.id, entityType: 'User', entityId: u?.id, after: { reason, email, via: 'staff.precheck' } }).catch(() => {});
  };

  const user = await findUserByEmail(email);
  const okPw = await passwordMatches(user?.passwordHash, password);
  if (!user || !user.passwordHash || !isStaffTotpRole(user.role)) {
    await failed(user ? 'not_allowed' : 'unknown_account', user);
    return Response.json({ ok: false });
  }
  if (!okPw) {
    await failed('bad_password', user);
    return Response.json({ ok: false });
  }
  // Only AFTER a correct password: tell a blocked user why, instead of a
  // misleading "invalid credentials". Unauthenticated callers learn nothing.
  if (user.deletedAt) {
    return Response.json({ ok: false, closed: true, message: 'This account has been closed. Contact your platform super admin.' });
  }
  if (user.suspendedAt) {
    return Response.json({ ok: false, suspended: true, message: 'This account is suspended. Contact your platform super admin.' });
  }

  if (user.role === Role.KITCHEN && isAdminAppAgent(meta.userAgent)) {
    return Response.json({ ok: false, wrongApp: true, message: 'This is a kitchen login. It works on the kitchen screen at portal.flavrly.in, not in this app.' });
  }

  if (user.role !== Role.KITCHEN && isKitchenAppAgent(meta.userAgent)) {
    return Response.json({ ok: false, wrongApp: true, message: NOT_A_KITCHEN_LOGIN });
  }

  // A SUPER_ADMIN-issued password must be replaced before anything else.
  if (user.mustChangePassword) return Response.json({ ok: true, status: 'change_password' });

  if (!isTotpEnrolled(user)) {
    const { qr, secret, otpauth } = await startEnrollment(user.id, user.email ?? email);
    return Response.json({ ok: true, status: 'enroll', qr, secret, otpauth });
  }
  const wait = await totpWaitMs(email);
  if (wait > 0) return Response.json({ ok: false, locked: true, retryAfterSeconds: Math.ceil(wait / 1000) });
  return Response.json({ ok: true, status: 'totp' });
}
