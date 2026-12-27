/**
 * Where Razorpay's redirect checkout (in-app browsers) sends the customer back, by a cross-site form post.
 *
 * Nothing in the request is trusted: the order id only says which payments to ask Razorpay about. No session
 * cookie arrives with a cross-site post, so nothing about the order is revealed here either.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { log } from '@/server/log';
import { rateLimit } from '@/server/http/rate-limit';
import { reconcileRazorpayPayment } from '@/server/payments/reconcile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Relative, so it stays on whichever host the customer is on.
const go = (path: string) => new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });

async function handle(req: NextRequest) {
  const orderId = new URL(req.url).searchParams.get('orderId') ?? '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(orderId)) return go('/orders');
  const rl = await rateLimit(req, { name: 'rzp-callback', limit: 30, windowMs: 60_000 });
  if (rl.ok) {
    try {
      const payment = await prisma.payment.findFirst({
        where: { orderId, providerName: 'razorpay', status: { in: ['PENDING', 'AUTHORIZED', 'FAILED'] } },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (payment) await reconcileRazorpayPayment(payment.id, 'callback');
    } catch (e) {
      log.warn({ err: (e as Error).message, orderId }, 'razorpay callback: reconcile failed, the status page will ask again');
    }
  }
  return go(`/checkout/payment-status?orderId=${encodeURIComponent(orderId)}`);
}

export const GET = handle;
export const POST = handle;
