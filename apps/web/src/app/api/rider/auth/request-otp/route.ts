/**
 * POST /api/rider/auth/request-otp
 *
 * Native rider app — step 1 of login. Sends a phone OTP, but ONLY if the phone
 * belongs to a registered rider. This is what keeps the native app rider-only:
 * a customer's or staff member's phone simply can't get a code here.
 *
 * Body: { phone: string, digits?: 4 }   without digits: a 6-digit code (rider app 1.2.0 and older)
 * 200:  { ok: true, devCode?: string, testAccount?: true }
 *       devCode only outside production or with DEMO_MODE=true (server/otp.ts)
 *       A phone that is NOT a rider gets the same { ok: true } and no code is
 *       sent (no enumeration of registered riders); verify-otp then fails.
 * 502:  { error }                         the code could not be delivered; every number
 *                                         gets this when no SMS provider is set up
 * 429:  { error, retryAfter }             asked again too soon: same for every number,
 *                                         rider or not (or another limit in server/otp.ts)
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { findUserByPhone } from '@/server/user-lookup';
import { sendOtp, OtpRateLimitedError, OtpDeliveryError } from '@/server/otp';
import { otpRequestGate } from '@/server/http/otp-request-gate';
import { rateLimit } from '@/server/http/rate-limit';
import { log } from '@/server/log';
import { clientIp } from '@/server/http/client-ip'; // C10: not the client-supplied first XFF hop

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ phone: z.string().min(8).max(20), digits: z.literal(4).optional().catch(undefined) });


export async function POST(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'rider-otp-send', limit: 30, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  try {
    const input = await parseJsonBody(req, Body);
    if (!input.ok) return input.response;
    const { phone, digits } = input.data;

    const blocked = await otpRequestGate(req, 'rider-otp', phone);
    if (blocked) return blocked;

    // Rider-only gate: the phone must already belong to a RIDER account.
    const user = await findUserByPhone(phone, 'RIDER');
    // Deleted accounts (incl. a removed test rider) can never sign in (verify
    // refuses them), so don't text them a code either.
    if (!user || user.role !== 'RIDER' || user.deletedAt) {
      // Same answer as a real send — a 404 here let anyone enumerate riders.
      return Response.json({ ok: true });
    }

    const r = await sendOtp({
      phone,
      digits,
      purpose: 'login',
      ipAddress: clientIp(req.headers) ?? undefined,
      testAccountRoles: ['RIDER'],
    });
    return Response.json(r);
  } catch (e) {
    if (e instanceof OtpRateLimitedError) {
      return Response.json(
        { error: e.message, retryAfter: e.retryAfterSeconds },
        { status: 429, headers: { 'Retry-After': String(e.retryAfterSeconds) } }
      );
    }
    if (e instanceof OtpDeliveryError) return Response.json({ error: e.message }, { status: 502 });
    log.warn({ err: (e as Error).message }, 'rider code request failed');
    return Response.json({ error: 'Could not send a code. Check the number and try again.' }, { status: 400 });
  }
}
