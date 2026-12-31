import type { NextRequest } from 'next/server';
import { rateLimit } from '@/server/http/rate-limit';
import { payReturn } from '@/server/phone-order-pay';

export const dynamic = 'force-dynamic';

/** Where Razorpay's redirect checkout sends the caller back, by a cross-site form post. See payments/rzp/callback. */
async function handle(req: NextRequest) {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  const known = /^[A-Za-z0-9_-]{32}$/.test(t);
  if (known && (await rateLimit(req, { name: 'pay-link-return', limit: 30, windowMs: 60_000 })).ok) await payReturn(t);
  // Relative, so it stays on whichever host the customer is on.
  return new Response(null, { status: 303, headers: { Location: known ? `/pay?t=${t}` : '/', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}

export const GET = handle;
export const POST = handle;
