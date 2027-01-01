/**
 * POST /api/auth/staff/enroll  { email, password, code }
 *
 * Step 2 (first-time only). Re-validates the password, then confirms the first
 * Google Authenticator code against the pending secret and activates 2FA. After
 * { ok:true, recoveryCodes } the client completes a normal signIn with the same
 * code and shows the recovery codes once.
 */
import { NextRequest } from 'next/server';
import { audit } from '@/server/audit';
import { rateLimit } from '@/server/http/rate-limit';
import { requestMeta } from '@/server/http/client-ip';
import { passwordMatches } from '@/server/auth/password';
import { findUserByEmail, normalizeEmail } from '@/server/user-lookup';
import { getPlatformSecurity, isLockedOut, recordLoginFailure } from '@/server/2fa';
import { isStaffTotpRole, confirmEnrollment, generateRecoveryCodes } from '@/server/user-totp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'staff-enroll', limit: 20, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  let body: { email?: string; password?: string; code?: string } = {};
  try { body = (await req.json()) ?? {}; } catch { /* ignore */ }
  const email = normalizeEmail(body.email);
  const meta = requestMeta(req.headers);
  const password = String(body.password ?? '');
  const code = String(body.code ?? '').trim();
  if (!email || !password || !code) return Response.json({ ok: false });

  // F6: this route verifies the password, so it shares the login lockout —
  // otherwise it is a password oracle that sidesteps the email-password gate.
  if (await isLockedOut(email, meta.ipAddress)) {
    await audit('auth.login.locked', { ...meta, entityType: 'User', after: { email, via: 'staff.enroll' } }).catch(() => {});
    return Response.json({ ok: false });
  }
  const sec = await getPlatformSecurity().catch(() => ({ lockoutMinutes: undefined }));
  const lockoutMinutes = sec.lockoutMinutes ?? 15;

  const failed = async (reason: string, u: { id: string } | null) => {
    await recordLoginFailure(email, lockoutMinutes, meta.ipAddress);
    await audit('auth.login.failed', { ...meta, actorId: u?.id, entityType: 'User', entityId: u?.id, after: { reason, email, via: 'staff.enroll' } }).catch(() => {});
  };

  const user = await findUserByEmail(email);
  const okPw = await passwordMatches(user?.passwordHash, password);
  if (!user || !user.passwordHash || !isStaffTotpRole(user.role) || user.suspendedAt || user.deletedAt) {
    await failed(user ? 'not_allowed' : 'unknown_account', user);
    return Response.json({ ok: false });
  }
  if (!okPw) {
    await failed('bad_password', user);
    return Response.json({ ok: false });
  }

  const ok = await confirmEnrollment(user.id, code);
  if (!ok) {
    await failed('totp_invalid', user);
    return Response.json({ ok: false });
  }
  // Single-use recovery codes for a lost authenticator — shown to the user
  // exactly once, here; only their hashes are stored.
  const recoveryCodes = await generateRecoveryCodes(user.id);
  return Response.json({ ok: true, recoveryCodes }, { headers: { 'Cache-Control': 'no-store' } });
}
