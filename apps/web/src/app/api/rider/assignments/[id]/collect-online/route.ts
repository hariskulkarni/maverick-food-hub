/**
 * Rider-initiated digital collection for a cash-on-delivery order.
 *
 *   POST /api/rider/assignments/[id]/collect-online  → open a PhonePe PayPage or a Razorpay payment link
 *   GET  /api/rider/assignments/[id]/collect-online  → poll until it settles
 *   POST /api/rider/assignments/[id]/take-cash       → close it again and take cash (its own route)
 *
 * Why this exists: a large share of Indian doorstep "cash" orders end with the
 * customer wanting to pay by UPI instead. Today the rider has no way to accept
 * that, so the amount lands in `CodCollection` as cash-in-hand they must carry
 * and later deposit. This lets the rider hand over their phone (or show a UPI
 * QR), take the money digitally, and settle the COD record on the spot.
 *
 * There is no PhonePe *mobile SDK* involved: the rider app opens the same
 * PayPage URL the web checkout uses, in an in-app browser. That keeps one
 * capture path — the PayPage, the webhook, the status API and the sweeper are
 * all shared with web checkout, so a rider-collected payment reconciles through
 * exactly the same code as a customer-collected one.
 *
 * Safety: the amount is always the order total (never rider-supplied), the
 * assignment must belong to the calling rider, and the order must not already
 * be paid.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { log } from '@/server/log';
import { setRiderTold } from '@/server/rider-cod';
import { rateLimit } from '@/server/http/rate-limit';
import { startOnlinePayment, OnlinePaymentError } from '@/server/payments/online';
import { checkoutGateway } from '@/server/payments';
import { startRazorpayDoorPayment } from '@/server/payments/razorpay-link';
import { reconcilePhonePePayment, reconcileRazorpayPayment } from '@/server/payments/reconcile';
import { PaymentMethod, PaymentStatus } from '@prisma/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The assignment, if it belongs to the authenticated rider. */
async function riderAssignment(assignmentId: string, userId: string) {
  const profile = await prisma.riderProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!profile) return null;
  const assignment = await prisma.riderAssignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      riderId: true,
      order: {
        select: {
          id: true,
          code: true,
          total: true,
          isTest: true,
          paymentMethod: true,
          branch: { select: { restaurantId: true } },
          payments: {
            where: { providerName: { in: ['phonepe', 'razorpay'] } },
            orderBy: { createdAt: 'desc' },
            select: { id: true, status: true, errorMessage: true, providerName: true, providerData: true },
          },
        },
      },
    },
  });
  if (!assignment || assignment.riderId !== profile.id) return null;
  return assignment;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rl = await rateLimit(req, { name: 'rider-collect-online', limit: 10, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const { id } = await params;
  const assignment = await riderAssignment(id, session.user.id);
  if (!assignment) return new Response('Not found', { status: 404 });

  const order = assignment.order;
  if (order.paymentMethod !== PaymentMethod.COD) {
    return Response.json(
      { error: 'This order is not cash on delivery.', reason: 'not_cod' },
      { status: 400 },
    );
  }

  try {
    // The rider never supplies the amount — it is always the order total.
    const paySession =
      (await checkoutGateway(order.branch.restaurantId, order.isTest)) === 'RAZORPAY'
        ? await startRazorpayDoorPayment(order.id)
        : await startOnlinePayment(order.id, {
            method: PaymentMethod.PHONEPE,
            amount: Number(order.total),
            // Shorter than web checkout: the rider is standing at the door.
            expireAfterSec: 300,
          });
    await setRiderTold(prisma, order.id, null);
    log.info({ orderId: order.id, riderId: assignment.riderId }, 'rider opened digital COD collection');
    return Response.json({
      ok: true,
      orderCode: order.code,
      amount: Number(order.total),
      payment: paySession,
    });
  } catch (e) {
    if (e instanceof OnlinePaymentError) {
      return Response.json({ error: e.message, reason: 'payment_start_failed' }, { status: e.status });
    }
    log.error({ err: (e as Error).message, orderId: order.id }, 'rider digital COD collection failed');
    return Response.json({ error: 'Could not start the payment.', reason: 'payment_start_failed' }, { status: 502 });
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rl = await rateLimit(req, { name: 'rider-collect-status', limit: 60, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const { id } = await params;
  const assignment = await riderAssignment(id, session.user.id);
  if (!assignment) return new Response('Not found', { status: 404 });

  const { payments } = assignment.order;
  /** From here on the rider knows that no cash is due, so confirming the delivery needs no reminder. */
  const answer = async (body: { state: string; [k: string]: unknown }) => {
    if (body.state === 'COMPLETED') await setRiderTold(prisma, assignment.order.id, 'PAID');
    return Response.json(body);
  };
  const payment = payments[0];
  if (!payment) return Response.json({ state: 'NONE' });

  // An earlier page can be paid after a newer one was opened.
  if (payments.some((p) => p.status === PaymentStatus.CAPTURED)) {
    return answer({ state: 'COMPLETED', paymentStatus: PaymentStatus.CAPTURED });
  }
  /** Before the rider is told to take cash, every earlier Razorpay page must be known to be unpaid. */
  const earlier = async (): Promise<'COMPLETED' | 'PENDING' | 'FAILED'> => {
    for (const p of payments.slice(1)) {
      if (p.providerName !== 'razorpay') continue;
      const { state } = await reconcileRazorpayPayment(p.id, 'poll');
      if (state !== 'UNPAID') return state === 'CAPTURED' ? 'COMPLETED' : 'PENDING';
    }
    return 'FAILED';
  };

  if (payment.status === PaymentStatus.REFUNDED) {
    return answer({ state: 'COMPLETED', paymentStatus: payment.status });
  }

  if (payment.providerName === 'razorpay') {
    const { state } = await reconcileRazorpayPayment(payment.id, 'poll');
    const expireAt = (payment.providerData as { expireAt?: number } | null)?.expireAt ?? 0;
    const over = state === 'UNPAID' && (payment.status === PaymentStatus.FAILED || expireAt < Date.now());
    const shown = state === 'CAPTURED' ? 'COMPLETED' : over ? await earlier() : 'PENDING';
    return answer({
      state: shown,
      indeterminate: state === 'UNKNOWN',
      error: shown === 'FAILED' ? 'The payment page has closed and no money was taken. Open it again, or take cash.' : undefined,
    });
  }

  const outcome = await reconcilePhonePePayment(payment.id);
  const shown =
    outcome.status === PaymentStatus.CAPTURED ? 'COMPLETED' : outcome.status === PaymentStatus.FAILED ? await earlier() : 'PENDING';
  return answer({
    state: shown,
    paymentStatus: outcome.status,
    indeterminate: Boolean(outcome.indeterminate),
    error: shown === 'COMPLETED' ? undefined : (outcome.error ?? payment.errorMessage ?? undefined),
  });
}
