/**
 * POST /api/rider/web/application/request-otp — rider portal, applicant path.
 *
 * Someone who applied at /signup/rider but has no rider account yet can check
 * their application status. We text a code (purpose phone_verify — separate
 * counters from login) only when an application exists for the phone AND the
 * phone isn't already a rider account (riders sign in normally instead).
 *
 * Body: { phone }   200: { ok: true, devCode? }, also when nothing was sent because
 * there is no application (or the phone is a rider): the answer must not say which.
 * 502: { error } when the code could not be delivered. 429: asked again too soon.
 * Same-origin only (riderCookieRequestAllowed).
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { sendOtp, OtpDeliveryError, OtpRateLimitedError } from '@/server/otp';
import { legacyPhoneForms } from '@/server/phone';
import { findUserByPhone } from '@/server/user-lookup';
import { rateLimit } from '@/server/http/rate-limit';
import { otpRequestGate } from '@/server/http/otp-request-gate';
import { clientIp } from '@/server/http/client-ip';
import { riderCookieRequestAllowed } from '@/server/rider-auth';
import { parseOrJsonError } from '@/server/zod-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ phone: z.string().trim().min(8).max(20), digits: z.literal(4).optional().catch(undefined) });

export async function POST(req: NextRequest) {
  if (!riderCookieRequestAllowed(req.headers)) {
    return Response.json({ error: 'Cross-origin request blocked.' }, { status: 403 });
  }
  const rl = await rateLimit(req, { name: 'rider-application-otp', limit: 5, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const { phone, digits } = parsed;
  const blocked = await otpRequestGate(req, 'rider-application-otp', phone);
  if (blocked) return blocked;

  const [application, user] = await Promise.all([
    prisma.riderApplication.findFirst({ where: { phone: { in: [phone, ...legacyPhoneForms(phone)] } }, select: { id: true } }),
    findUserByPhone(phone, 'RIDER'),
  ]);
  if (!application || user?.role === 'RIDER') {
    return Response.json({ ok: true });
  }
  try {
    const r = await sendOtp({ phone, digits, purpose: 'phone_verify', ipAddress: clientIp(req.headers) ?? undefined });
    return Response.json(r);
  } catch (e) {
    if (e instanceof OtpRateLimitedError) {
      return Response.json(
        { error: e.message, retryAfter: e.retryAfterSeconds },
        { status: 429, headers: { 'Retry-After': String(e.retryAfterSeconds) } },
      );
    }
    if (e instanceof OtpDeliveryError) return Response.json({ error: e.message }, { status: 502 });
    return Response.json({ error: 'Could not send the code. Please try again.' }, { status: 502 });
  }
}
