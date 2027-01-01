/**
 * Online payment sessions — the one place a gateway checkout is opened.
 *
 * `placeOrder` calls this immediately after committing an order, and the
 * "retry payment" route calls it again when a customer comes back to an order
 * whose first attempt failed or expired. Keeping both on one path means the
 * merchant-order-id scheme, the Payment row shape and the metadata we send are
 * identical no matter how the session started.
 *
 * Each attempt gets its own `merchantOrderId` (`<orderId>-<n>`) because PhonePe
 * rejects a reused one with a bare BAD_REQUEST, and because a fresh id keeps the
 * webhook → Payment lookup unambiguous when a customer retries.
 */

import { prisma } from '../db';
import { log } from '../log';
import { paymentProvider, youpiEnabledForRestaurant, type PaymentProvider, type ProviderOrder } from './index';
import { brand } from '@/lib/brand';
import { OrderStatus, PaymentMethod, PaymentStatus } from '@prisma/client';
import { PAYABLE_STATUSES, reconcileRazorpayPayment } from './razorpay-reconcile';
import { ONLINE_MIN_MESSAGE, RAZORPAY_MIN_PAISE } from './razorpay';
import { razorpaySiteUrl } from './razorpay-creds';
import { phonePaymentsAvailable, phonePayRefusal } from '../phone-order-rules';
import { createPgAttempt, precheckPgAttempt, PgAttemptError } from '../pg/attempts';
import { decimalToPaise, paiseToInrString } from '../pg/money';

/** Payment methods that open a gateway checkout rather than settling in-app. */
export const ONLINE_METHODS: PaymentMethod[] = [PaymentMethod.RAZORPAY, PaymentMethod.PHONEPE];

export function isOnlineMethod(m: PaymentMethod | string | null | undefined): boolean {
  return m === PaymentMethod.RAZORPAY || m === PaymentMethod.PHONEPE;
}

export class OnlinePaymentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface OnlinePaymentSession {
  /** Our Payment row id. */
  paymentId: string;
  providerName: string;
  /** Razorpay order id, or PhonePe merchantOrderId. Also on Payment.providerRef. */
  providerOrderId: string;
  amount: number;
  currency: string;
  /** PhonePe: PayPage token URL to open (iframe or redirect). */
  redirectUrl?: string;
  /** Razorpay: publishable key for the browser SDK. */
  publicKey?: string;
  /** PhonePe: mercury bundle matching the credential's environment. */
  checkoutScriptUrl?: string;
  env?: string;
  expireAt?: number;
  /** Razorpay: customer details already known, so the checkout does not ask again. */
  prefill?: { name?: string; email?: string; contact?: string };
  /** Razorpay: where its redirect mode posts back to. */
  callbackUrl?: string;
}

/** What the customer reads when a gateway refuses. The gateway's own words go to the Payment row and the log only. */
const START_FAILED = 'We could not open the payment window. No money was taken. Please try again in a moment.';

function toSession(paymentId: string, p: ProviderOrder): OnlinePaymentSession {
  return {
    paymentId,
    providerName: p.providerName,
    providerOrderId: p.providerOrderId,
    amount: p.amount,
    currency: p.currency,
    redirectUrl: p.redirectUrl,
    publicKey: p.publicKey,
    checkoutScriptUrl: p.checkoutScriptUrl,
    env: p.env,
    expireAt: p.expireAt,
  };
}

/**
 * Open a gateway checkout for an order and record the pending Payment row.
 *
 * `amount` may be passed by the caller (placeOrder already knows the final
 * total, including dine-in deposit credits) — otherwise the order total is
 * used. Returns the data the browser needs to launch the checkout.
 */
export async function startOnlinePayment(
  orderId: string,
  opts: {
    method?: PaymentMethod;
    amount?: number;
    expireAfterSec?: number;
    /**
     * 'youpi' opts this attempt into the Flavrly PG rail (experimental, per-restaurant
     * APPROVED). Omitted = the restaurant's normal gateway, exactly as before.
     * The Payment stays PENDING; only reconcile/webhook may capture it.
     */
    rail?: 'youpi';
  } = {},
): Promise<OnlinePaymentSession> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      customer: { select: { name: true, phone: true, email: true } },
      branch: { select: { id: true, restaurantId: true } },
      payments: { select: { id: true, method: true, status: true, providerName: true } },
    },
  });
  if (!order) throw new OnlinePaymentError('Order not found.', 404);

  const amount = opts.amount ?? Number(order.total);
  if (!(amount > 0)) throw new OnlinePaymentError('Order total must be greater than zero.');

  // Already paid? Never open a second checkout — that is how customers get
  // double-charged.
  if (order.payments.some((p) => p.status === PaymentStatus.CAPTURED)) {
    throw new OnlinePaymentError('This order is already paid.', 409);
  }

  if (order.source === 'PHONE') {
    const refusal = await phonePayRefusal(order.id);
    if (refusal) throw new OnlinePaymentError(refusal, 409);
    if (opts.rail === 'youpi' || !(await phonePaymentsAvailable(order.branch.restaurantId, order.isTest))) {
      throw new OnlinePaymentError('Online payment is not available for this restaurant right now.', 503);
    }
  }

  if (order.isTest && opts.rail === 'youpi') throw new OnlinePaymentError('Online payment is not available for this restaurant right now.', 503);

  // A retry of an order whose earlier attempt was Flavrly PG stays on Flavrly PG.
  // Flavrly PG never supersedes or re-mints blindly: createPgAttempt decides (contract D8).
  if (opts.rail === 'youpi' || order.payments.some((p) => p.providerName === 'youpi')) {
    await refuseIfPaidOnRazorpay(order.payments, false);
    return startYoupiSession(order, opts);
  }

  let provider: PaymentProvider;
  try {
    provider = await paymentProvider(order.branch.restaurantId, { test: order.isTest });
  } catch (e) {
    log.error({ err: (e as Error).message, orderId: order.id }, 'no payment gateway for order');
    throw new OnlinePaymentError('Online payment is not available for this restaurant right now.', 503);
  }
  await refuseIfPaidOnRazorpay(order.payments, provider.name === 'razorpay');
  if (provider.name === 'razorpay') return startRazorpaySession(order, provider, amount);

  // C7: mark any prior non-terminal online attempt as superseded before minting
  // a new PayPage. This is informational — a late capture on an abandoned
  // attempt is still caught by the reconciler's order-level over-collection
  // guard — but it leaves an operator-visible marker and does not clobber the
  // row's providerData (errorMessage is a plain column).
  const stale = order.payments.filter((p) => isOnlineMethod(p.method) && p.status === PaymentStatus.PENDING);
  if (stale.length > 0) {
    await prisma.payment.updateMany({
      where: { id: { in: stale.map((p) => p.id) }, status: PaymentStatus.PENDING },
      data: { errorMessage: 'Superseded by a newer payment attempt on this order.' },
    });
  }

  const method = opts.method ?? (order.paymentMethod as PaymentMethod);

  // Attempt number = existing online payment rows + 1. Used to mint a unique
  // merchant order id per attempt.
  const attempt = order.payments.filter((p) => isOnlineMethod(p.method)).length + 1;
  const merchantOrderId = `${order.id}-${attempt}`;

  // H13: create the local Payment row BEFORE calling the gateway. Previously the
  // gateway order was minted first; if the row insert failed or the process died
  // in between, the customer had a live PayPage they could pay with no record
  // anywhere, and the webhook/sweeper had nothing to attach to. providerRef is
  // seeded with merchantOrderId (locatable on a crash) and filled with the real
  // gateway ref after createOrder succeeds; a gateway failure marks the row FAILED.
  const payment = await prisma.payment.create({
    data: {
      orderId: order.id,
      method: isOnlineMethod(method) ? method : PaymentMethod.RAZORPAY,
      status: PaymentStatus.PENDING,
      amount: amount as any,
      currency: order.currency || 'INR',
      providerName: provider.name,
      providerRef: merchantOrderId,
      credentialOwnerId: provider.credentialOwnerId ?? null,
      providerData: { _merchantOrderId: merchantOrderId, _attempt: attempt } as any,
    },
  });

  let providerOrder: ProviderOrder;
  try {
    providerOrder = await provider.createOrder({
      orderId: order.id,
      orderCode: order.code,
      amount,
      currency: order.currency || 'INR',
      customer: order.customer,
      restaurantId: order.branch.restaurantId,
      branchId: order.branch.id,
      merchantOrderId,
      expireAfterSec: opts.expireAfterSec,
    });
  } catch (e) {
    log.error({ err: (e as Error).message, orderId: order.id, provider: provider.name }, 'gateway createOrder failed');
    await prisma.payment
      .update({ where: { id: payment.id }, data: { status: PaymentStatus.FAILED, errorMessage: (e as Error).message } })
      .catch(() => {});
    throw new OnlinePaymentError(START_FAILED, 502);
  }

  await prisma.payment.update({
    where: { id: payment.id },
    data: {
      providerName: providerOrder.providerName,
      providerRef: providerOrder.providerOrderId,
      providerData: {
        ...(providerOrder.raw as Record<string, unknown>),
        // Kept out of `raw` deliberately: these are ours, not the gateway's.
        _merchantOrderId: providerOrder.providerOrderId,
        _attempt: attempt,
        _gatewayOrderId: providerOrder.gatewayOrderId ?? null,
        _expireAt: providerOrder.expireAt ?? null,
      } as any,
    },
  });

  return toSession(payment.id, providerOrder);
}

/**
 * An earlier Razorpay attempt may have gone through without us hearing about it. Ask before taking money again.
 * Razorpay itself takes one payment per open order; another gateway knows nothing of it, so there only a clear "not paid" will do.
 */
async function refuseIfPaidOnRazorpay(payments: { id: string; status: PaymentStatus; providerName: string | null }[], staysOnRazorpay: boolean) {
  for (const p of payments) {
    if (p.providerName !== 'razorpay') continue;
    const { state } = await reconcileRazorpayPayment(p.id, 'retry');
    if (state === 'CAPTURED') throw new OnlinePaymentError('This order is already paid.', 409);
    if (staysOnRazorpay ? state === 'UNKNOWN' && p.status === PaymentStatus.AUTHORIZED : state !== 'UNPAID') {
      throw new OnlinePaymentError('Your earlier payment is still being confirmed. Please wait a few minutes.', 409);
    }
  }
}

const OPENING_MS = 20_000; // longer than one gateway call may take

/**
 * Razorpay session. Every "Pay now" on an order shares one open Razorpay order while the amount and the
 * account stay the same, so two tabs cannot pay twice: Razorpay accepts one payment per order.
 */
async function startRazorpaySession(
  order: {
    id: string;
    code: string;
    paymentMethod: PaymentMethod | string;
    customer: { name: string | null; phone: string | null; email: string | null };
    branch: { id: string; restaurantId: string };
    payments: { id: string; status: PaymentStatus; providerName: string | null }[];
  },
  provider: PaymentProvider,
  amount: number,
): Promise<OnlinePaymentSession> {
  const amountPaise = decimalToPaise(amount.toFixed(2));
  if (amountPaise < RAZORPAY_MIN_PAISE) throw new OnlinePaymentError(ONLINE_MIN_MESSAGE);

  const session = (paymentId: string, providerOrderId: string): OnlinePaymentSession => ({
    paymentId,
    providerName: 'razorpay',
    providerOrderId,
    amount: amountPaise / 100,
    currency: 'INR',
    publicKey: provider.gatewayKeyId,
    prefill: {
      name: order.customer.name ?? undefined,
      email: order.customer.email ?? undefined,
      contact: order.customer.phone ?? undefined,
    },
    callbackUrl: `${razorpaySiteUrl()}/api/payments/rzp/callback?orderId=${encodeURIComponent(order.id)}`,
  });

  /** The open attempt to share, or a new row that this caller must open at the gateway. */
  const claim = () =>
    prisma.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT "status" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;
        const rows = await tx.payment.findMany({ where: { orderId: order.id }, orderBy: { createdAt: 'desc' } });
        if (rows.some((p) => p.status === PaymentStatus.CAPTURED)) throw new OnlinePaymentError('This order is already paid.', 409);
        if (!PAYABLE_STATUSES.includes(locked.status)) throw new OnlinePaymentError('This order can no longer be paid.', 409);
        if (rows.some((p) => p.providerName === 'razorpay' && p.status === PaymentStatus.AUTHORIZED)) {
          throw new OnlinePaymentError('Your earlier payment is still being confirmed. Please wait a few minutes.', 409);
        }
        const open = rows.find(
          (p) =>
            p.providerName === 'razorpay' &&
            p.status === PaymentStatus.PENDING &&
            !p.gatewayLinkId &&
            p.credentialOwnerId === provider.credentialOwnerId &&
            p.gatewayKeyId === provider.gatewayKeyId &&
            decimalToPaise(p.amount) === amountPaise,
        );
        if (open?.providerRef?.startsWith('order_')) return { row: open, mine: false };
        if (open && Date.now() - open.createdAt.getTime() < OPENING_MS) return { row: open, mine: false };
        const row = await tx.payment.create({
          data: {
            orderId: order.id,
            method: isOnlineMethod(order.paymentMethod) ? (order.paymentMethod as PaymentMethod) : PaymentMethod.RAZORPAY,
            status: PaymentStatus.PENDING,
            amount: paiseToInrString(amountPaise),
            currency: 'INR',
            providerName: 'razorpay',
            credentialOwnerId: provider.credentialOwnerId,
            gatewayKeyId: provider.gatewayKeyId,
          },
        });
        return { row, mine: true };
      },
      { isolationLevel: 'ReadCommitted' }, // reads after the lock must see what the previous holder committed
    );

  // Another tab may be opening the same attempt right now: wait for its Razorpay order instead of making a second.
  const giveUp = Date.now() + OPENING_MS;
  let claimed = await claim();
  while (!claimed.mine && !claimed.row.providerRef?.startsWith('order_')) {
    if (Date.now() > giveUp) throw new OnlinePaymentError(START_FAILED, 503);
    await new Promise((r) => setTimeout(r, 300));
    claimed = await claim();
  }
  const { row, mine } = claimed;
  if (!mine) return session(row.id, row.providerRef!);

  try {
    const { providerOrderId } = await provider.createOrder({
      orderId: order.id,
      orderCode: order.code,
      amount: amountPaise / 100,
      currency: 'INR',
      customer: {},
      merchantOrderId: row.id,
    });
    await prisma.payment.update({ where: { id: row.id }, data: { providerRef: providerOrderId } });
    return session(row.id, providerOrderId);
  } catch (e) {
    // Even if Razorpay did open the order, no browser ever received its id, so nobody can pay it.
    log.error({ err: (e as Error).message, orderId: order.id, paymentId: row.id }, 'razorpay: could not open an order');
    await prisma.payment
      .updateMany({ where: { id: row.id, status: PaymentStatus.PENDING }, data: { status: PaymentStatus.FAILED, errorMessage: (e as Error).message } })
      .catch(() => {});
    throw new OnlinePaymentError(START_FAILED, 502);
  }
}

/**
 * P0-2: refuse a Flavrly PG checkout before placeOrder commits anything. Returns null when the
 * session would be allowed, or a customer-safe refusal message.
 */
export async function precheckYoupiPayment(restaurantId: string, customerId: string, amount: number | string): Promise<string | null> {
  let amountPaise: number;
  try {
    amountPaise = decimalToPaise(typeof amount === 'number' ? amount.toFixed(2) : amount);
  } catch {
    return 'Order total is not a valid INR amount.';
  }
  try {
    await precheckPgAttempt({ restaurantId, customerId }, { amountPaise });
    return null;
  } catch (e) {
    if (e instanceof PgAttemptError) return e.message;
    throw e;
  }
}

/**
 * Flavrly PG rail: attempt identity, limits, receiver readback and unknown-outcome handling
 * live in createPgAttempt (pg/attempts.ts). The Payment stays PENDING; only the
 * reconciliation engine's allocateBankCredit() may capture it (contract D3).
 */
async function startYoupiSession(
  order: {
    id: string;
    customerId: string;
    total: unknown;
    currency: string | null;
    paymentMethod: PaymentMethod | string;
    customer: { name: string | null; phone: string | null };
    branch: { restaurantId: string };
  },
  opts: { method?: PaymentMethod; amount?: number },
): Promise<OnlinePaymentSession> {
  // Fail loud rather than silently routing a Flavrly PG request to another gateway.
  if (!(await youpiEnabledForRestaurant(order.branch.restaurantId))) {
    throw new OnlinePaymentError('Flavrly PG is not available for this restaurant.', 400);
  }
  if (!brand.url) {
    throw new OnlinePaymentError('Flavrly PG return URL is not configured (brand.url missing)', 500);
  }
  let amountPaise: number;
  try {
    amountPaise = decimalToPaise((opts.amount ?? order.total) as string | number);
  } catch {
    throw new OnlinePaymentError('Order total is not a valid INR amount.', 400);
  }
  const method = opts.method ?? (order.paymentMethod as PaymentMethod);
  try {
    const s = await createPgAttempt(
      { id: order.id, restaurantId: order.branch.restaurantId, customerId: order.customerId, customer: order.customer },
      {
        amountPaise,
        method: isOnlineMethod(method) ? method : PaymentMethod.RAZORPAY,
        currency: order.currency || 'INR',
        // Flavrly PG sends the customer back here; the page only polls, never trusts the return.
        redirectUrl: `${brand.url.replace(/\/+$/, '')}/checkout/payment-status?orderId=${encodeURIComponent(order.id)}&provider=youpi`,
      },
    );
    return {
      paymentId: s.paymentId,
      providerName: 'youpi',
      providerOrderId: s.gatewayPaymentId,
      amount: s.amountPaise / 100,
      currency: 'INR',
      redirectUrl: s.checkoutUrl,
      expireAt: s.expiresAt.getTime(),
    };
  } catch (e) {
    if (e instanceof PgAttemptError) {
      log.warn({ orderId: order.id, code: e.code }, 'youpi.start_failed');
      throw new OnlinePaymentError(e.message, e.status);
    }
    throw e;
  }
}
