/**
 * Order refund engine.
 *
 * Platform policy (Flavrly, as /refunds promises): money goes back to the ORIGINAL
 * payment method. WALLET is for cash and wallet orders, the wallet share of an order,
 * or when the customer asks for wallet credit. The chosen destination is always
 * recorded on the Refund row for audit.
 *
 * The amount is capped at the order total minus anything already refunded, so a
 * sequence of partial refunds can never exceed the order value.
 *
 * Money movement + the Refund record happen in a single transaction. The order
 * status is then advanced (best-effort) through the refund funnel so downstream
 * side-effects (signup-bonus restore, freebie stock restore) fire via
 * transitionOrder.
 */
import { prisma } from './db';
import { audit } from './audit';
import { transitionOrder } from './orders';
import { log } from './log';
import { phonepeProvider, resolvePhonePeConfig } from './payments/phonepe';
import { isWithinRefundWindow, REFUND_WINDOW_DAYS } from './payments/phonepe-events';
import { toMerchantId } from './payments/phonepe-api';
import { OrderStatus, RefundDestination } from '@prisma/client';
import { nanoid } from 'nanoid';
import { paidTwice } from '@/lib/checkout-helpers';
import { requestPgRefund, PgRefundError, walletRefundAllowed } from './pg/refunds';
import { decimalToPaise } from './pg/money';
import { RefundError } from './refund-error';
import { gatewayPaymentIdOf } from './razorpay/shared';
import { COUNTS_TOWARDS_ORDER_CAP, isOutsideOrder, lockOrder, orderPot, razorpayReceived, refundRazorpayPayment } from './razorpay/refunds';
import { walletRestoredForOrder } from './order-benefits';

export type RefundDest = 'WALLET' | 'ORIGINAL_PAYMENT';

export interface RefundInput {
  orderId: string;
  amount: number;
  reason?: string | null;
  destination: RefundDest;
  actorId?: string | null;
  actorRole?: string | null;
  ipAddress?: string | null;
}

export interface RefundResult {
  refundId: string;
  destination: RefundDest;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  amount: number;
  walletCredited: number;
  /** Operator guidance when the refund still needs human action (Flavrly PG manual bank refund). */
  note?: string;
}

export { RefundError };

/** The restaurant that owns a branch, or null. */
async function restaurantIdForBranch(branchId?: string | null): Promise<string | null> {
  if (!branchId) return null;
  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { restaurantId: true } });
  return branch?.restaurantId ?? null;
}

/** Statuses from which a refund may be issued. */
const REFUNDABLE: OrderStatus[] = [
  OrderStatus.DELIVERED,
  OrderStatus.DELIVERY_FAILED,
  OrderStatus.CANCELLED,
  OrderStatus.CANCELLED_BY_CUSTOMER,
  OrderStatus.CANCELLED_BY_RESTAURANT,
  OrderStatus.CANCELLED_BY_ADMIN,
  OrderStatus.REFUND_PENDING,
  OrderStatus.REFUND_INITIATED
];

async function refundFlavrlyPgOrder(input: RefundInput, amount: number, orderId: string): Promise<RefundResult> {
  if (input.destination === 'WALLET' && !walletRefundAllowed()) {
    throw new RefundError(
      "This order was paid by direct UPI (Flavrly PG) straight into the restaurant's bank account, so wallet credit is " +
        'disabled. Choose the original payment method to start a manual bank refund.',
      409
    );
  }
  if (!input.actorId) throw new RefundError('A signed-in admin is required to request a Flavrly PG refund.', 401);
  try {
    const v = await requestPgRefund({
      orderId,
      amountPaise: decimalToPaise(amount.toFixed(2)),
      reason: input.reason?.trim() || 'Refund requested by admin',
      actor: { id: input.actorId, role: input.actorRole },
      kind: 'ORDER',
      method: input.destination === 'WALLET' ? 'WALLET' : 'MANUAL_BANK'
    });
    return {
      refundId: v.refundId,
      destination: input.destination,
      status: 'PENDING',
      amount,
      walletCredited: 0,
      note:
        'Manual refund recorded as PENDING. Nothing has been sent yet: a second admin must approve it, the money must be ' +
        "returned from the restaurant's bank account, and the bank refund reference must then be recorded."
    };
  } catch (e) {
    if (e instanceof PgRefundError) throw new RefundError(e.message, e.status);
    throw e;
  }
}

export async function refundOrder(input: RefundInput): Promise<RefundResult> {
  const amount = Math.round(input.amount * 100) / 100;
  if (!(amount > 0)) throw new RefundError('Refund amount must be greater than zero.');

  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    include: { payments: true, refunds: true, codCollection: true }
  });
  if (!order) throw new RefundError('Order not found.', 404);

  // Flavrly PG (direct-to-merchant UPI): the money is in the restaurant's own bank
  // account and the gateway has no refund API. Never credit the wallet by default
  // or record a gateway refund; hand off to the manual two-person bank refund flow.
  // Its own pot check (bank-allocated money minus non-FAILED refunds) replaces the
  // order-total cap below. Decided by the captured payment's rail; with nothing
  // captured, any Flavrly PG attempt routes here too (and is refused unless the
  // bank-confirmed money exists) so unverified money is never wallet-credited.
  const captured = order.payments.find((p) => p.status === 'CAPTURED');
  if (captured ? captured.providerName === 'youpi' : order.payments.some((p) => p.providerName === 'youpi')) {
    return refundFlavrlyPgOrder(input, amount, order.id);
  }

  // Test money is not real, the wallet is.
  if (order.isTest && input.destination === 'WALLET') throw new RefundError('This was a test order, so nothing goes to the wallet.');

  if (!REFUNDABLE.includes(order.status)) {
    throw new RefundError(`Order in status ${order.status} cannot be refunded.`);
  }

  // P0-3: cap cumulative refunds at what the customer actually paid for this order — the charged
  // total PLUS the wallet amount debited at checkout (order.total is net of it), unless the cancel
  // give-back already returned that wallet amount.
  const walletPart = (await walletRestoredForOrder(prisma, order.id)) ? 0 : Number(order.walletApplied ?? 0);
  // Razorpay orders: never give back more than Razorpay really collected (a cancelled unpaid order collected nothing).
  // A cash order that was never delivered collected nothing either.
  const cashNeverPaid =
    order.paymentMethod === 'COD' && order.status !== 'DELIVERED' && !order.deliveredAt && !order.payments.some((p) => p.status === 'CAPTURED' || p.status === 'REFUNDED');
  const received = cashNeverPaid ? 0 : razorpayReceived(order);
  // Cash and online both kept: the customer can get both back.
  const twice = paidTwice(order);
  const refundBase = Math.min(Number(order.total), received ?? Infinity) + walletPart + twice;
  // A FAILED refund returned no money, and refunds of a duplicate payment are not this order's money.
  const countedRefunds = order.refunds.filter(
    (r) => r.status !== 'FAILED' && !isOutsideOrder(order.payments.find((p) => p.id === r.paymentId))
  );
  const alreadyRefunded = countedRefunds.reduce((s, r) => s + Number(r.amount), 0);
  const remaining = Math.round((refundBase - alreadyRefunded) * 100) / 100;
  if (remaining <= 0) {
    if (order.payments.some((p) => p.extraCapturedAt && p.status !== 'REFUNDED')) {
      throw new RefundError('This payment arrived after the order was closed and is refunded automatically. If that refund failed, a super admin can send it again from the Razorpay screen.', 409);
    }
    throw new RefundError(received === 0 ? 'No payment was received for this order, so there is nothing to refund.' : 'This order is already fully refunded.');
  }
  if (amount > remaining) {
    throw new RefundError(`Refund exceeds the refundable balance (₹${remaining.toFixed(2)} left).`);
  }

  // The captured payment (if any) — required for ORIGINAL_PAYMENT, optional for
  // WALLET (e.g. COD orders never captured a gateway payment).
  const capturedPayment = order.payments.find((p) => p.status === 'CAPTURED') ?? null;

  let result: RefundResult;

  if (input.destination === 'ORIGINAL_PAYMENT' && capturedPayment?.providerName === 'razorpay' && gatewayPaymentIdOf(capturedPayment)) {
    const gw = await refundRazorpayPayment({
      paymentId: capturedPayment.id,
      amountPaise: decimalToPaise(amount.toFixed(2)),
      reason: input.reason ?? null,
      actorId: input.actorId ?? null
    });
    await audit('order.refund', {
      actorId: input.actorId,
      actorRole: input.actorRole,
      entityType: 'Order',
      entityId: order.id,
      after: { refundId: gw.refundId, amount, destination: 'ORIGINAL_PAYMENT', status: gw.status, fullRefund: amount >= remaining },
      ipAddress: input.ipAddress
    }).catch(() => {});
    if (gw.status === 'FAILED') throw new RefundError(`Razorpay refused the refund: ${gw.error}`, 502);
    return {
      refundId: gw.refundId,
      destination: 'ORIGINAL_PAYMENT',
      status: gw.status,
      amount,
      walletCredited: 0,
      ...(gw.status === 'PENDING' ? { note: 'Refund sent, waiting for confirmation from Razorpay. Do not send it again.' } : {})
    };
  }

  if (input.destination === 'WALLET') {
    // Razorpay refunds hold the cap under the Order lock, so a wallet refund of such an order must take it too.
    const viaRazorpay = order.payments.some((p) => p.providerName === 'razorpay');
    const refund = await prisma.$transaction(async (tx) => {
      if (viaRazorpay) await lockOrder(tx, order.id);
      // H7: re-check the cap INSIDE the transaction. `remaining` above was read
      // outside any transaction and Refund has no natural unique key, so a
      // double-click could create two refunds that together exceed the order
      // total. Re-sum here (and the Serializable isolation below makes two
      // concurrent refunds conflict rather than both committing).
      const priorAgg = await tx.refund.aggregate({ where: { orderId: order.id, ...COUNTS_TOWARDS_ORDER_CAP }, _sum: { amount: true } });
      // Razorpay orders are read again as a whole: a payment can turn out to be late or extra after the check above.
      const remainingNow = viaRazorpay
        ? (await orderPot(tx, order.id)).left / 100
        : Math.round((refundBase - Number(priorAgg._sum.amount ?? 0)) * 100) / 100;
      if (amount > remainingNow) {
        throw new RefundError(`Refund exceeds the refundable balance (₹${remainingNow.toFixed(2)} left).`);
      }
      const wallet = await tx.wallet.upsert({
        where: { userId: order.customerId },
        update: { balance: { increment: amount as any } },
        create: { userId: order.customerId, balance: amount as any }
      });
      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          orderId: order.id,
          type: 'REFUND',
          amount: amount as any,
          note: input.reason ?? `Refund for order ${order.code ?? order.id}`
        }
      });
      return tx.refund.create({
        data: {
          orderId: order.id,
          paymentId: capturedPayment?.id ?? null,
          amount: amount as any,
          reason: input.reason ?? null,
          destination: RefundDestination.WALLET,
          status: 'COMPLETED',
          createdById: input.actorId ?? null
        }
      });
    }, { isolationLevel: viaRazorpay ? 'ReadCommitted' : 'Serializable' });
    result = { refundId: refund.id, destination: 'WALLET', status: 'COMPLETED', amount, walletCredited: amount };
  } else {
    // ORIGINAL_PAYMENT — reverse the charge on the gateway. Requires a captured
    // payment to refund against.
    if (!capturedPayment) {
      throw new RefundError('No captured online payment to refund — use the wallet instead.');
    }
    // The gateway can only reverse what it captured; the wallet share goes back to the wallet.
    const origRefunded = countedRefunds
      .filter((r) => r.destination === RefundDestination.ORIGINAL_PAYMENT)
      .reduce((s, r) => s + Number(r.amount), 0);
    const capturedLeft = Math.round((Number(capturedPayment.amount) - origRefunded) * 100) / 100;
    if (amount > capturedLeft) {
      throw new RefundError(
        `Only ₹${Math.max(0, capturedLeft).toFixed(2)} of the captured payment can be returned to the original method; refund the rest to the wallet.`
      );
    }
    // Razorpay is handled above. PhonePe stays PENDING until its webhook or sweep confirms. When no
    // credentials are configured (dev/mock), it settles immediately so the flow stays end-to-end usable.
    let gatewayRefundId: string | null = null;
    let providerRefundKey: string | null = null;
    let gatewayName: string | null = null;
    // C5: the failure path is the default. Only a confirmed gateway outcome may
    // flip this true (PhonePe COMPLETED). Previously this started true, so a skipped gateway block wrote a
    // COMPLETED refund with a fabricated reference and no money moved.
    let settledNow = false;

    if (capturedPayment.providerName === 'phonepe' && capturedPayment.providerRef) {
      // PhonePe hard-caps refunds at 3 months from the original transaction.
      // Fail here with a clear message rather than eating a
      // REFUND_FOR_TXN_OLDER_THAN_LIMIT round-trip.
      if (!isWithinRefundWindow(capturedPayment.updatedAt ?? capturedPayment.createdAt)) {
        throw new RefundError(
          `PhonePe only accepts refunds within ${REFUND_WINDOW_DAYS} days of the payment. Refund to the customer's wallet instead.`
        );
      }
      const cfg = await resolvePhonePeConfig(await restaurantIdForBranch(order.branchId));
      if (cfg) {
        // PhonePe keys refunds on a merchant-generated id, and treats a repeat
        // of the same id as the same refund — so this doubles as our
        // idempotency key. Minted before the call and stored on providerRef so
        // a crash mid-flight is recoverable by the reconciler.
        const merchantRefundId = toMerchantId(`rfnd-${nanoid(16)}`);
        try {
          const provider = phonepeProvider(cfg);
          const gw = await provider.refund({
            originalMerchantOrderId: capturedPayment.providerRef,
            merchantRefundId,
            amount,
            reason: input.reason ?? undefined
          });
          if (!gw.ok) throw new Error(gw.error || 'PhonePe rejected the refund');
          providerRefundKey = merchantRefundId;
          gatewayRefundId = gw.gatewayRefundId ?? null;
          gatewayName = 'phonepe';
          // PhonePe refunds start PENDING and settle asynchronously; the
          // pg.refund.completed webhook (or the sweeper) flips them.
          settledNow = gw.status === 'COMPLETED';
        } catch (e) {
          throw new RefundError(`Gateway refund failed: ${(e as Error).message}`, 502);
        }
      }
    }

    // C5: never record a COMPLETED refund when no real gateway was reached. If no
    // gateway block ran (unknown provider, or credentials that could not be
    // resolved/decrypted), refuse in production rather than fabricating a
    // COMPLETED mock refund. Dev and genuine mock payments keep immediate settle.
    if (!gatewayName) {
      const isMockPayment = !capturedPayment.providerName || capturedPayment.providerName === 'mock';
      if (process.env.NODE_ENV === 'production' && process.env.DEMO_MODE !== 'true' && !isMockPayment) {
        throw new RefundError(
          `Cannot refund the ${capturedPayment.providerName} payment for order ${order.id}: ` +
            `no gateway credentials could be resolved, so the refund was NOT recorded. ` +
            `Configure the gateway credentials, or refund to the customer's wallet instead.`,
          502
        );
      }
      // Dev / mock: immediate settlement is fine.
      settledNow = true;
    }

    const providerRef = providerRefundKey ?? `rfnd_${Math.random().toString(36).slice(2, 12)}`;
    const refund = await prisma.$transaction(async (tx) => {
      // H7: re-check the cap inside the transaction (see WALLET path).
      const priorAgg = await tx.refund.aggregate({ where: { orderId: order.id, ...COUNTS_TOWARDS_ORDER_CAP }, _sum: { amount: true } });
      const remainingNow = Math.round((refundBase - Number(priorAgg._sum.amount ?? 0)) * 100) / 100;
      if (amount > remainingNow) {
        throw new RefundError(`Refund exceeds the refundable balance (₹${remainingNow.toFixed(2)} left).`);
      }
      const r = await tx.refund.create({
        data: {
          orderId: order.id,
          paymentId: capturedPayment.id,
          amount: amount as any,
          reason: input.reason ?? null,
          destination: RefundDestination.ORIGINAL_PAYMENT,
          status: settledNow ? 'COMPLETED' : 'PENDING',
          providerRef,
          providerData: gatewayName
            ? { provider: gatewayName, gatewayRefundId, merchantRefundId: providerRef, pending: !settledNow }
            : { provider: capturedPayment.providerName ?? 'mock', mock: true },
          createdById: input.actorId ?? null
        }
      });
      // Only mark the payment REFUNDED once actually settled (mock path). A real
      // gateway refund waits for the webhook to confirm before flipping status.
      if (settledNow && amount >= capturedLeft) {
        await tx.payment.update({ where: { id: capturedPayment.id }, data: { status: 'REFUNDED' } });
      }
      return r;
    }, { isolationLevel: 'Serializable' });
    result = {
      refundId: refund.id,
      destination: 'ORIGINAL_PAYMENT',
      status: settledNow ? 'COMPLETED' : 'PENDING',
      amount,
      walletCredited: 0
    };
  }

  // Advance the order through the refund funnel (best-effort). A full refund
  // settles to REFUNDED; a partial refund parks at REFUND_INITIATED so the order
  // stays visibly "refund in progress". Failures here never undo the refund —
  // the Refund row + money movement above are the source of truth.
  const fullRefund = amount >= remaining;
  // Settle to REFUNDED only when the refund is actually COMPLETED and full. A
  // PENDING gateway refund parks at REFUND_INITIATED until the webhook confirms.
  const settleToRefunded = fullRefund && result.status === 'COMPLETED';
  // Money paid twice went back; the order itself is still paid and stays as it is.
  const onlyExtra = twice > 0 && alreadyRefunded + amount <= twice + 0.005;
  if (!onlyExtra) try {
    const alreadyInFunnel: OrderStatus[] = [OrderStatus.REFUND_PENDING, OrderStatus.REFUND_INITIATED];
    if (!alreadyInFunnel.includes(order.status)) {
      await transitionOrder(order.id, OrderStatus.REFUND_PENDING, { actorId: input.actorId ?? undefined, note: input.reason ?? undefined });
    }
    await transitionOrder(order.id, settleToRefunded ? OrderStatus.REFUNDED : OrderStatus.REFUND_INITIATED, {
      actorId: input.actorId ?? undefined,
      note: input.reason ?? undefined
    });
  } catch (e) {
    log.error({ err: (e as Error).message, orderId: order.id }, 'refund: order status advance failed (refund itself succeeded)');
  }

  await audit('order.refund', {
    actorId: input.actorId,
    actorRole: input.actorRole,
    entityType: 'Order',
    entityId: order.id,
    after: { refundId: result.refundId, amount, destination: result.destination, status: result.status, fullRefund },
    ipAddress: input.ipAddress
  }).catch(() => {});

  return result;
}
