/** Phone orders, the caller's side: whoever holds the link may see, pay or refuse this one order, and nothing else. */
import { realPhone } from '@/lib/brand-sample';
import { OrderStatus, type Payment } from '@prisma/client';
import { itemOptions } from '@/lib/kot';
import type { MoneyBackState, PayState, PayView } from '@/lib/phone-order';
import { STATUS_LABELS } from '@/lib/utils';
import { audit } from './audit';
import { prisma } from './db';
import { log } from './log';
import { OnlinePaymentError, startOnlinePayment, type OnlinePaymentSession } from './payments/online';
import { closeUnneededLink } from './payments/razorpay-link';
import { isLinkRow } from './payments/razorpay-reconcile';
import { confirmRazorpayCheckout, razorpayOrderState } from './payments/razorpay-order-state';
import { razorpaySiteUrl } from './payments/razorpay-creds';
import { releaseOrderAfterCapture } from './payments/reconcile';
import { PHONE_ORDER_CHANGED, orderUnavailable, phonePayRefusal, phonePaymentsAvailable, phoneTokenHash } from './phone-order-rules';
import { PhoneOrderError, closeUnpaid, isChanging, isConfirming, isUnpaid, loadPhoneOrder, refundState, type LoadedPhoneOrder } from './phone-orders';
import { groupRootIdFor } from './group-scope';
import { publishPhoneOrder } from './orders';

const LINK_LIVES_MS = 7 * 86_400_000;
const LINK_CHECK_MS = 10_000; // every open page asks again every 15 seconds

/** The same answer for a wrong, made-up and long-finished link. */
async function byToken(t: string): Promise<LoadedPhoneOrder> {
  const p = /^[A-Za-z0-9_-]{32}$/.test(t) ? await loadPhoneOrder({ tokenHash: phoneTokenHash(t) }) : null;
  if (!p || Date.now() - p.createdAt.getTime() > LINK_LIVES_MS) throw new PhoneOrderError('This link does not work. Please call the restaurant.', 'not_found', 404);
  return p;
}

const announce = async (p: LoadedPhoneOrder) => publishPhoneOrder(p.id, p.branchId, await groupRootIdFor(p.restaurantId));

const REFUND: Record<MoneyBackState, string> = {
  REFUNDING: 'We received your payment, but this order cannot be made. Your money is being sent back to where you paid from.',
  REFUND_SENT: 'Your money has been sent back to where you paid from.',
  NOT_REFUNDED: 'We received your payment, but this order was cancelled. Please call the restaurant about your refund.',
};
const MESSAGE: Partial<Record<PayState, string>> = {
  EXPIRED: 'The time to pay has ended, so nothing was ordered. Please call the restaurant to order again.',
  CANCELLED: 'This order was cancelled. Please call the restaurant if you still want it.',
  CHANGED: 'The restaurant is changing this order. Please wait a minute and open the link again.',
  NOT_MINE: 'Thank you for telling us. This order was cancelled and nothing will be charged.',
};

export async function payView(t: string): Promise<PayView> {
  let p = await byToken(t);
  // A payment window was opened, or Razorpay texted its own page: Razorpay may know more than we do.
  let confirming = isConfirming(p);
  const links = p.order.payments.filter((x) => x.providerName === 'razorpay' && isLinkRow(x));
  const due = links.some((x) => Date.now() - x.updatedAt.getTime() > LINK_CHECK_MS);
  if (isUnpaid(p.order.status) && (due || p.order.payments.some((x) => x.providerName === 'razorpay' && x.providerRef))) {
    const { state } = await razorpayOrderState(p.orderId, 'phone-link');
    // This look counts as the job's look, so do the rest of its work too.
    if (state === 'UNPAID') for (const x of links) await closeUnneededLink(x.id);
    p = await byToken(t);
    confirming = isUnpaid(p.order.status) && (state === 'CONFIRMING' || isConfirming(p));
  }
  const o = p.order;
  const now = new Date();
  const paid = o.statusEvents.length > 0;
  const refund = refundState(p);
  const gone = !p.closedReason && isUnpaid(o.status) && !confirming && p.expiresAt > now ? await orderUnavailable(o.id, now) : null;
  const state: PayState = p.closedReason ?? (paid ? 'PAID' : isChanging(p) ? 'CHANGED' : !isUnpaid(o.status) ? 'CANCELLED' : confirming ? 'PAYING' : p.expiresAt <= now ? 'EXPIRED' : gone ? 'UNAVAILABLE' : 'OPEN');
  const [branch, payable] = await Promise.all([
    prisma.branch.findUniqueOrThrow({ where: { id: o.branchId }, select: { phone: true, restaurant: { select: { name: true, logoUrl: true, contactPhone: true } } } }),
    state === 'OPEN' ? phonePaymentsAvailable(p.restaurantId, o.isTest) : false,
  ]);
  const secret = state === 'NOT_MINE'; // the person said it is not theirs: show nothing about it
  const charge = (label: string, amount: unknown) => ({ label, amount: Number(amount) });
  return {
    state,
    message: refund ? REFUND[refund] : gone ? `${gone} Please call the restaurant.` : MESSAGE[state] ?? null,
    restaurant: { name: branch.restaurant.name, logoUrl: branch.restaurant.logoUrl, phone: realPhone(branch.phone) ?? realPhone(branch.restaurant.contactPhone) },
    code: o.code,
    firstName: secret ? '' : p.callerName.split(/\s+/)[0]!,
    items: secret ? [] : o.items.map((i) => ({ name: i.name, quantity: i.quantity, options: itemOptions(i) || null, total: Number(i.unitPrice) * i.quantity })),
    charges: secret ? [] : [
      charge('Subtotal', o.subtotal), charge('Discount', -Number(o.discountAmount)), charge('Delivery', o.deliveryFee), charge('Packing', o.packagingFee), charge('Tax', o.taxAmount),
    ].filter((c, i) => i === 0 || c.amount !== 0),
    total: secret ? 0 : Number(o.total),
    fulfillmentType: o.fulfillmentType,
    area: secret ? null : o.address?.city ?? null,
    scheduledFor: o.scheduledFor?.toISOString() ?? null,
    expiresAt: p.expiresAt.toISOString(),
    methods: payable ? ['UPI', 'Cards', 'Net banking'] : [],
    tracking: paid ? {
      status: o.status,
      label: STATUS_LABELS[o.status],
      readyAt: o.estimatedReadyAt?.toISOString() ?? null,
      etaMin: o.estimatedDeliveryAt && o.estimatedDeliveryAt > now ? Math.ceil((o.estimatedDeliveryAt.getTime() - now.getTime()) / 60_000) : null,
    } : null,
    pickupCode: paid && o.fulfillmentType === 'PICKUP' && !o.pickupCodeVerified && !o.cancelledAt ? o.pickupCode : null,
    deliveryCode: paid && !secret && o.fulfillmentType === 'DELIVERY' && !o.deliveryOtpVerified && !o.cancelledAt ? o.deliveryOtp : null,
    refund,
  };
}

/** The person tapped the page. Reading the link is not enough: chat apps open links by themselves to show a preview. */
export async function payOpened(t: string): Promise<void> {
  const p = await byToken(t);
  const { count } = await prisma.phoneOrder.updateMany({ where: { id: p.id, openedAt: null, closedReason: null }, data: { openedAt: new Date() } });
  if (count) await announce(p);
}

export async function payStart(t: string): Promise<OnlinePaymentSession> {
  const p = await byToken(t);
  if (isChanging(p)) throw new PhoneOrderError(MESSAGE.CHANGED!, 'changed');
  if (!isUnpaid(p.order.status)) throw new PhoneOrderError(p.order.statusEvents.length ? 'This order is already paid.' : 'This order is closed. Please call the restaurant.', 'closed');
  const refusal = await phonePayRefusal(p.orderId);
  if (refusal) throw new PhoneOrderError(refusal, 'unavailable');
  try {
    const session = await startOnlinePayment(p.orderId);
    await payOpened(t);
    await announce(p);
    // The link may be in the wrong hands: no phone number or email goes with it.
    return { ...session, prefill: undefined, callbackUrl: `${razorpaySiteUrl()}/api/pay/return?t=${t}` };
  } catch (e) {
    if (e instanceof OnlinePaymentError) throw new PhoneOrderError(e.message, 'payment_start_failed', e.status);
    throw e;
  }
}

export type PayVerify = 'PAID' | 'PENDING' | 'REFUNDING';

/** The payment may be for the order this link had before it was changed; that money is on its way back. */
async function paymentFor(p: LoadedPhoneOrder, providerOrderId: string): Promise<Payment | null> {
  return prisma.payment.findFirst({
    where: { providerRef: providerOrderId, OR: [{ orderId: p.orderId }, { order: { customerId: p.order.customerId, source: 'PHONE', cancelReason: PHONE_ORDER_CHANGED, branch: { restaurantId: p.restaurantId } } }] },
  });
}

export async function payVerify(t: string, data: { providerOrderId: string; providerPaymentId?: string; signature?: string }): Promise<PayVerify> {
  const p = await byToken(t);
  const payment = await paymentFor(p, data.providerOrderId);
  if (!payment) throw new PhoneOrderError('Payment not found.', 'not_found', 404);
  if (payment.providerName === 'mock') {
    // The same rule as confirm-mock-payment: development and demo only.
    if (process.env.NODE_ENV === 'production' && process.env.DEMO_MODE !== 'true') throw new PhoneOrderError('Payment not found.', 'not_found', 404);
    const refusal = payment.status === 'PENDING' ? await phonePayRefusal(p.orderId) : null;
    if (refusal) throw new PhoneOrderError(refusal, 'unavailable');
    const { count } = await prisma.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'CAPTURED' } });
    if (count) await releaseOrderAfterCapture(payment.orderId, 'Payment captured (mock)');
    return 'PAID';
  }
  if (payment.providerName !== 'razorpay' || !data.providerPaymentId || !data.signature) throw new PhoneOrderError('Payment could not be verified.', 'bad_payment', 400);
  const outcome = await confirmRazorpayCheckout(payment, { providerOrderId: data.providerOrderId, providerPaymentId: data.providerPaymentId, signature: data.signature });
  if (outcome === 'BAD_SIGNATURE') throw new PhoneOrderError('Payment could not be verified.', 'bad_payment', 400);
  if (outcome === 'PENDING') return 'PENDING';
  const { state } = await razorpayOrderState(payment.orderId, 'phone-link');
  return state === 'PAID' ? 'PAID' : state === 'REFUNDING' || state === 'NOT_REFUNDED' ? 'REFUNDING' : 'PENDING';
}

/** "Not my order": ends the unpaid order. */
export async function payNotMine(t: string): Promise<void> {
  const p = await byToken(t);
  if (p.closedReason) return;
  if (isChanging(p)) await prisma.phoneOrder.updateMany({ where: { id: p.id, orderId: p.orderId, closedReason: null }, data: { closedReason: 'NOT_MINE' } });
  else if (!isUnpaid(p.order.status)) throw new PhoneOrderError('This order is already paid. Please call the restaurant.', 'paid');
  else await closeUnpaid(p, OrderStatus.CANCELLED_BY_CUSTOMER, { note: 'The person who got the link said it is not their order', closed: 'NOT_MINE' });
  await audit('phone_order.not_mine', { restaurantId: p.restaurantId, entityType: 'PhoneOrder', entityId: p.id, after: { orderId: p.orderId } });
  await announce(p);
}

/** Back from Razorpay's own page (browsers inside other apps). Nothing in the request is trusted: we ask Razorpay. */
export async function payReturn(t: string): Promise<void> {
  try {
    const p = await byToken(t);
    if (isUnpaid(p.order.status)) await razorpayOrderState(p.orderId, 'phone-callback');
  } catch (e) {
    if (!(e instanceof PhoneOrderError)) log.warn({ err: (e as Error).message }, 'phone order return: check failed, the page will ask again');
  }
}
