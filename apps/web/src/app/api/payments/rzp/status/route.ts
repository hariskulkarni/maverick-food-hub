/** GET /api/payments/rzp/status?orderId= : the customer's own order, polled by the payment-status page. */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { rateLimit } from '@/server/http/rate-limit';
import { razorpayOrderState } from '@/server/payments/razorpay-order-state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'rzp-status', limit: 60, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const orderId = new URL(req.url).searchParams.get('orderId');
  if (!orderId) return Response.json({ error: 'orderId is required' }, { status: 400 });
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { customerId: true } });
  if (!order || order.customerId !== session.user.id) return new Response('Not found', { status: 404 });
  return Response.json({ state: await razorpayOrderState(orderId, 'poll') }, { headers: { 'Cache-Control': 'no-store' } });
}
