/**
 * Rider OTP sign-in (step 2), shared by the native app's
 * POST /api/rider/auth/verify-otp (client 'rider-app') and the web portal's
 * POST /api/rider/web/session (client 'rider-web'). Confirms the account is a
 * RIDER, verifies the OTP, starts a rider session for that surface and issues
 * a 7-day session-bound token.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { findUserByPhone } from '@/server/user-lookup';
import { verifyOtp } from '@/server/otp';
import { signRiderToken } from '@/server/rider-auth';
import { rateLimit } from '@/server/http/rate-limit';
import { audit } from '@/server/audit';
import { startRiderSession, type RiderClient } from '@/server/sessions';
import { requestMeta } from '@/server/http/client-ip';
import { log } from '@/server/log';
import { prisma } from '@/server/db';
import { isPausedRider } from '@/server/active-rider';


const Body = z.object({
  phone: z.string().min(8).max(20),
  code: z.string().min(4).max(8)
});

/**
 * Shared by the native app (client 'rider-app') and the web portal's
 * /api/rider/web/session (client 'rider-web'). The client decides which older
 * session the new login supersedes — never the other surface's.
 */
export async function verifyRiderOtp(req: NextRequest, client: RiderClient) {
  const rl = await rateLimit(req, { name: 'rider-otp-verify', limit: 60, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  try {
    const { phone, code } = Body.parse(await req.json());

    // Anyone who is not a rider gets the same answer as a wrong code, so this
    // route cannot be used to find out whose number belongs to a rider.
    const user = await findUserByPhone(phone, 'RIDER');
    const ok = !!user && user.role === 'RIDER' && !user.deletedAt && (await verifyOtp({ phone, code, purpose: 'login' }));
    if (!ok) return Response.json({ error: 'invalid_code' }, { status: 401 });

    // Suspended accounts cannot log in (a super-admin has blocked them); said
    // only after the code proved the caller owns the number. A paused rider may
    // sign in: every route then decides what stays open (rider-auth auth()).
    const riderProfile = user.suspendedAt ? await prisma.riderProfile.findUnique({ where: { userId: user.id }, select: { pausedAt: true } }) : null;
    if (user.suspendedAt && !isPausedRider({ suspendedAt: user.suspendedAt, riderProfile })) {
      await audit('auth.login.failed', {
        ...requestMeta(req.headers),
        actorId: user.id,
        entityType: 'User',
        entityId: user.id,
        after: { reason: 'suspended', provider: 'rider-otp' }
      }).catch(() => {});
      return Response.json({ error: 'suspended' }, { status: 403 });
    }

    const sid = await startRiderSession(user.id, client, requestMeta(req.headers));
    if (!sid) return Response.json({ error: 'Could not start a session. Please try again.' }, { status: 503 });
    const { token, expiresAt } = signRiderToken(user.id, sid);
    return Response.json({
      token,
      expiresAt: expiresAt.toISOString(),
      rider: { id: user.id, name: user.name ?? null, phone: user.phone ?? null }
    });
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'rider sign-in failed');
    return Response.json({ error: 'Could not sign you in. Check the number and code, then try again.' }, { status: 400 });
  }
}
