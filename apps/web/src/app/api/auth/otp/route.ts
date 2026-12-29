import { NextRequest } from 'next/server';
import { z } from 'zod';
import { sendOtp, OtpRateLimitedError, OtpDeliveryError, OtpInvalidPhoneError } from '@/server/otp';
import { parseJsonBody } from '@/server/http/validate';
import { rateLimit } from '@/server/http/rate-limit';
// C10: the per-IP OTP caps must key on a header the client cannot forge.
import { clientIp } from '@/server/http/client-ip';

const Body = z.object({ phone: z.string().min(8).max(20) });


export async function POST(req: NextRequest) {
  // Coarse per-IP edge limit in front of the fine-grained per-phone/per-IP
  // limits inside sendOtp() — stops abusive bursts before they touch the DB.
  const rl = await rateLimit(req, { name: 'otp-send', limit: 30, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  const parsed = await parseJsonBody(req, Body);
  if (!parsed.ok) return parsed.response;
  try {
    const r = await sendOtp({ phone: parsed.data.phone, purpose: 'login', ipAddress: clientIp(req.headers) ?? undefined });
    return Response.json(r);
  } catch (e) {
    if (e instanceof OtpRateLimitedError) {
      return Response.json(
        { error: e.message, retryAfter: e.retryAfterSeconds },
        { status: 429, headers: { 'Retry-After': String(e.retryAfterSeconds) } }
      );
    }
    if (e instanceof OtpDeliveryError) return Response.json({ error: e.message }, { status: 502 });
    if (e instanceof OtpInvalidPhoneError) return Response.json({ error: e.message }, { status: 400 });
    throw e; // unexpected: logged by onRequestError, and the caller gets a plain 500
  }
}
