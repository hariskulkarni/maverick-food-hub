import crypto from 'node:crypto';
import { PaymentStatus, type Payment } from '@prisma/client';
import { moneyBack } from '@/lib/checkout-helpers';
import { prisma } from '../db';
import { secretMatches } from '../http/secret-compare';
import { razorpayKeySecrets, resolveRazorpayForPayment } from './razorpay-creds';
import { CLOSED_STATUSES, reconcileRazorpayPayment } from './razorpay-reconcile';

export interface RazorpayOrderState {
  /** NOT_REFUNDED: the order is closed, we have the money and no refund is under way. */
  state: 'PAID' | 'CONFIRMING' | 'UNPAID' | 'REFUNDING' | 'NOT_REFUNDED';
  /** With REFUNDING: the refund is complete, not still on its way. */
  refundSent?: boolean;
}

/** What to tell the customer about an order's money, asking Razorpay about every attempt still open. */
export async function razorpayOrderState(orderId: string, source: string): Promise<RazorpayOrderState> {
  const load = () => prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, payments: true, refunds: { select: { paymentId: true, status: true } } } });
  const settled = (o: Awaited<ReturnType<typeof load>>): RazorpayOrderState | null => {
    const paid = o.payments.some((p) => p.status === PaymentStatus.CAPTURED && !p.extraCapturedAt);
    if (paid && !CLOSED_STATUSES.includes(o.status)) return { state: 'PAID' };
    if (!paid && !o.payments.some((p) => p.extraCapturedAt || p.status === PaymentStatus.REFUNDED)) return null;
    const back = moneyBack(o.payments, o.refunds);
    return back === 'NOT_REFUNDED' ? { state: back } : { state: 'REFUNDING', refundSent: back === 'REFUND_SENT' };
  };
  const order = await load();
  const known = settled(order);
  if (known) return known;
  const states = [];
  for (const p of order.payments) if (p.providerName === 'razorpay') states.push((await reconcileRazorpayPayment(p.id, source)).state);
  return settled(await load()) ?? { state: states.some((s) => s !== 'UNPAID') ? 'CONFIRMING' : 'UNPAID' };
}

/**
 * What the checkout window reported. The signature shows the browser is not inventing this, but only Razorpay's own
 * answer, asked with the account that opened the session, says whether the money arrived.
 */
export async function confirmRazorpayCheckout(
  payment: Payment,
  data: { providerOrderId: string; providerPaymentId: string; signature: string },
): Promise<'CAPTURED' | 'PENDING' | 'BAD_SIGNATURE'> {
  const ownerId = payment.credentialOwnerId ?? (await resolveRazorpayForPayment(payment))?.ownerId;
  const secrets = ownerId ? await razorpayKeySecrets(ownerId) : [];
  const signed = secrets.some((s) =>
    secretMatches(data.signature, crypto.createHmac('sha256', s).update(`${data.providerOrderId}|${data.providerPaymentId}`).digest('hex')),
  );
  if (secrets.length && !signed) return 'BAD_SIGNATURE';
  return (await reconcileRazorpayPayment(payment.id, 'checkout')).state === 'CAPTURED' ? 'CAPTURED' : 'PENDING';
}
