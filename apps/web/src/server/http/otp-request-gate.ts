/**
 * Runs before a route looks up whether a number may get a code, so that a repeat
 * request, a malformed number or a missing SMS provider gets one answer for every
 * number and does not reveal who has an account.
 */
import { otpSendConfigured } from '../otp';
import { toIndianMobileE164 } from '../phone';
import { rateLimit } from './rate-limit';

// Just over the 45s resend cooldown in server/otp.ts, so that one never answers first.
const WINDOW_MS = 50_000;

export async function otpRequestGate(req: Request, name: string, rawPhone: string): Promise<Response | null> {
  const phone = toIndianMobileE164(rawPhone);
  if (!phone) return Response.json({ error: 'Enter a valid 10-digit Indian mobile number.' }, { status: 400 });
  if (!otpSendConfigured()) {
    return Response.json({ error: 'Could not send the verification code right now. Please try again.' }, { status: 502 });
  }
  const rl = await rateLimit(req, { name: `${name}-cooldown`, key: phone, ignoreIp: true, limit: 1, windowMs: WINDOW_MS });
  if (rl.ok) return null;
  return Response.json(
    { error: `Please wait ${rl.retryAfterSec}s before requesting another code.`, retryAfter: rl.retryAfterSec },
    { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
  );
}
