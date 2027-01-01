/**
 * POST /api/orders/[id]/cancel: the customer gives up an online order they have not paid. Coupon, wallet money and
 * points come back at once, so this happens only after the gateway says that nothing was paid and nothing is on its
 * way. Money that still arrives later is refunded by the capture path (razorpay-reconcile, CLOSED_STATUSES).
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { rateLimit } from '@/server/http/rate-limit';
import { mayHaveBeenPaid } from '@/server/jobs/unpaid-online-orders-sweep';
import { OrderTransitionError, transitionOrder } from '@/server/orders';
import { reconcilePhonePePayment } from '@/server/payments/reconcile';
import { canPayNow } from '@/lib/checkout-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const refuse = (error: string) => Response.json({ error }, { status: 409 });
const unsure = () => refuse('A payment for this order may still arrive, so we cannot cancel it yet. Check your payment, or try again in a few minutes.');

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const rl = await rateLimit(req, { name: 'order-cancel', limit: 10, windowMs: 60_000, key: session.user.id, ignoreIp: true });
  if (!rl.ok) return rl.response;

  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    select: { id: true, customerId: true, status: true, source: true, paymentMethod: true, payments: { select: { id: true, providerName: true } } },
  });
  if (!order || order.customerId !== session.user.id) return new Response('Not found', { status: 404 });
  if (order.status === 'CANCELLED_BY_CUSTOMER') return Response.json({ ok: true });
  // A phone order is closed from its payment link.
  if (order.source !== 'ONLINE' || !canPayNow(order)) return refuse('This order can no longer be cancelled here.');

  // Flavrly PG waits for the bank and closes its own unpaid orders.
  if (order.payments.some((p) => p.providerName === 'youpi') || (await prisma.pgPaymentAttempt.count({ where: { orderId: id } }))) return unsure();
  // Late PhonePe money is not refunded by itself, so its page must have ended.
  for (const p of order.payments.filter((x) => x.providerName === 'phonepe')) {
    if ((await reconcilePhonePePayment(p.id)).status !== 'FAILED') return unsure();
  }
  if (await mayHaveBeenPaid(id)) return unsure();

  try {
    await transitionOrder(id, 'CANCELLED_BY_CUSTOMER', { from: order.status, actorId: session.user.id, note: 'Cancelled by the customer before paying.' });
  } catch (e) {
    if (e instanceof OrderTransitionError) return unsure(); // paid or closed in this very moment
    throw e;
  }
  return Response.json({ ok: true });
}
