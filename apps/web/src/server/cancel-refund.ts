/**
 * A restaurant (or Flavrly support, or the unaccepted-orders job) cancelled an order. When the customer
 * already paid, the whole payment goes back by itself, to where it came from, and so do the wallet money
 * and points used on the order.
 *
 * The order is first queued as REFUND_PENDING, so whatever stops the automatic refund leaves it in the review
 * queue for a super admin. Once any refund exists for the order, a person is handling it and nothing is sent.
 */
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { prisma } from './db';
import { log } from './log';
import { giveBackWalletAndPoints } from './order-benefits';
import { transitionOrder } from './orders';
import { autoRefundRazorpay, lockOrder } from './razorpay/refunds';
import { alertOperators, gatewayPaymentIdOf } from './razorpay/shared';
import { refundOrder } from './refunds';

const REASON = 'Cancelled by the restaurant (automatic refund)';

/** NONE: nothing was paid. STARTED: a refund is on its way or done. REVIEW: a person has to send it. */
export type CancelRefund = 'NONE' | 'STARTED' | 'REVIEW';

/** Safe to call again: at most one automatic refund per payment. Never throws once the payment is read. */
export async function refundAfterRestaurantCancel(orderId: string, actorId?: string): Promise<CancelRefund> {
  const paid = await prisma.payment.findFirst({ where: { orderId, status: PaymentStatus.CAPTURED } });
  if (!paid) return 'NONE';
  // Losing this to a call at the same moment changes nothing: the refund below decides under the Order lock.
  await transitionOrder(orderId, OrderStatus.REFUND_PENDING, { actorId, note: 'Auto-queued after restaurant cancellation' }).catch((e) =>
    log.warn({ orderId, err: (e as Error).message }, 'restaurant cancel: order not queued for review'),
  );
  try {
    if (paid.providerName === 'razorpay' && gatewayPaymentIdOf(paid)) {
      await autoRefundRazorpay(paid.id, 'RESTAURANT_CANCEL', actorId);
    } else if (paid.providerName === 'phonepe' || paid.providerName === 'mock') {
      await refundOnce(orderId, Number(paid.amount), actorId);
    } else if (paid.providerName === 'youpi') {
      // The bank money is returned by hand; the wallet money and points on the order are ours to give back now.
      await giveBackOnce(orderId);
    }
    // Flavrly PG and cash have no gateway to send money back: they stay in the queue.
  } catch (e) {
    const error = (e as Error).message;
    log.error({ orderId, err: error }, 'restaurant cancel: automatic refund not sent, order left for review');
    await alertOperators({
      ownerId: paid.credentialOwnerId,
      kind: 'refund.failed',
      entityId: orderId,
      windowMin: 24 * 60,
      subject: 'Automatic refund not confirmed for a cancelled order',
      body: `A restaurant cancelled paid order ${orderId}, and its automatic refund was not confirmed.\nReason: ${error}\nLook in the payment gateway's dashboard first: if no refund is there, a super admin can send it from the order.`,
    }).catch(() => {});
  }
  const sent = await prisma.refund.count({ where: { orderId, status: { not: 'FAILED' } } });
  return sent ? 'STARTED' : 'REVIEW';
}

/** False, and nothing given back, when a refund already exists. */
function giveBackOnce(orderId: string): Promise<boolean> {
  return prisma.$transaction(
    async (tx) => {
      await lockOrder(tx, orderId);
      if (await tx.refund.count({ where: { orderId } })) return false;
      await giveBackWalletAndPoints(tx, orderId);
      return true;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}

async function refundOnce(orderId: string, amount: number, actorId?: string): Promise<void> {
  if (await giveBackOnce(orderId)) await refundOrder({ orderId, amount, destination: 'ORIGINAL_PAYMENT', reason: REASON, actorId });
}
