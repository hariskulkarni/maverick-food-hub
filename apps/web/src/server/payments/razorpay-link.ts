/**
 * Razorpay Payment Links: Razorpay-hosted payment pages. The amount is always the order total.
 *   - Paying a cash order at the door: the rider's phone shows the page; capture closes the cash record.
 *   - Phone orders: Razorpay itself texts the page to the caller.
 */
import { PaymentMethod, PaymentStatus, type Payment } from '@prisma/client';
import { z } from 'zod';
import { brand } from '@/lib/brand';
import { prisma } from '../db';
import { log } from '../log';
import { decimalToPaise } from '../pg/money';
import { orderUnavailable } from '../phone-order-rules';
import { checkoutGateway } from './index';
import { inTestMode } from './mode';
import { OnlinePaymentError, type OnlinePaymentSession } from './online';
import { ONLINE_MIN_MESSAGE, RAZORPAY_MIN_PAISE } from './razorpay';
import { RazorpayApiError, razorpayRequest } from './razorpay-api';
import { resolveRazorpayForNew, resolveRazorpayForPayment, type RazorpayOwner } from './razorpay-creds';
import { CLOSED_STATUSES, PAYABLE_STATUSES, reconcileRazorpayPayment } from './razorpay-reconcile';

const LINK_MS = 20 * 60_000; // Razorpay's minimum life is 15 minutes
export const OPENING_MS = 20_000;

const Link = z.object({ id: z.string().startsWith('plink_'), short_url: z.string().startsWith('https://'), amount: z.number().int() });
const LinkData = z.object({ shortUrl: z.string(), expireAt: z.number() });

/** Open (or show again) the payment page for a cash order. */
export async function startRazorpayDoorPayment(orderId: string): Promise<OnlinePaymentSession> {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { id: true, code: true, total: true, isTest: true, branch: { select: { restaurantId: true } }, payments: { where: { providerName: 'razorpay' }, select: { id: true } } },
  });
  const owner = await resolveRazorpayForNew(order.branch.restaurantId, order.isTest);
  if (!owner) throw new OnlinePaymentError('Online payment is not available for this restaurant right now.', 503);
  const amount = decimalToPaise(order.total);
  if (amount < RAZORPAY_MIN_PAISE) throw new OnlinePaymentError(ONLINE_MIN_MESSAGE);
  for (const p of order.payments) await reconcileRazorpayPayment(p.id, 'retry');

  const row = await prisma.$transaction(
    async (tx) => {
      const [locked] = await tx.$queryRaw<{ status: (typeof CLOSED_STATUSES)[number] }[]>`SELECT "status" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const rows = await tx.payment.findMany({ where: { orderId }, orderBy: { createdAt: 'desc' } });
      if (rows.some((p) => p.status === PaymentStatus.CAPTURED)) throw new OnlinePaymentError('This order is already paid.', 409);
      if (CLOSED_STATUSES.includes(locked.status)) throw new OnlinePaymentError('This order can no longer be paid.', 409);
      const cash = await tx.codCollection.findUnique({ where: { orderId }, select: { status: true } });
      if (cash && cash.status !== 'PENDING_COLLECTION') throw new OnlinePaymentError('Cash was already recorded for this order.', 409);
      if (rows.some((p) => p.providerName === 'razorpay' && p.status === PaymentStatus.AUTHORIZED)) {
        throw new OnlinePaymentError('The customer’s payment is still being confirmed. Please wait.', 409);
      }
      const open = rows.find((p) => {
        if (p.providerName !== 'razorpay' || p.status !== PaymentStatus.PENDING) return false;
        const data = LinkData.safeParse(p.providerData);
        return p.gatewayLinkId ? data.success && data.data.expireAt > Date.now() : Date.now() - p.createdAt.getTime() < OPENING_MS;
      });
      if (open?.gatewayLinkId) return open;
      if (open) throw new OnlinePaymentError('The payment page is already being opened. Please try again in a moment.', 409);
      return tx.payment.create({
        data: {
          orderId,
          method: PaymentMethod.RAZORPAY,
          status: PaymentStatus.PENDING,
          amount: order.total,
          currency: 'INR',
          providerName: 'razorpay',
          credentialOwnerId: owner.ownerId,
          gatewayKeyId: owner.creds.keyId,
        },
      });
    },
    { isolationLevel: 'ReadCommitted' },
  );

  const session = (id: string, d: z.infer<typeof LinkData>): OnlinePaymentSession => ({
    paymentId: row.id,
    providerName: 'razorpay',
    providerOrderId: id,
    amount: amount / 100,
    currency: 'INR',
    redirectUrl: d.shortUrl,
    expireAt: d.expireAt,
  });
  if (row.gatewayLinkId) return session(row.gatewayLinkId, LinkData.parse(row.providerData));

  try {
    const expireAt = Date.now() + LINK_MS;
    const link = Link.parse(
      await razorpayRequest<unknown>(owner.creds, 'POST', '/payment_links', {
        body: {
          amount,
          currency: 'INR',
          accept_partial: false,
          expire_by: Math.floor(expireAt / 1000),
          reference_id: row.id,
          description: `${brand.name} order ${order.code}`,
          notify: { sms: false, email: false },
          reminder_enable: false,
          notes: { orderId, paymentId: row.id },
        },
      }),
    );
    if (link.amount !== amount) throw new Error('Razorpay opened a link for a different amount');
    const data = { shortUrl: link.short_url, expireAt };
    await prisma.payment.update({ where: { id: row.id }, data: { gatewayLinkId: link.id, providerData: data } });
    return session(link.id, data);
  } catch (e) {
    // Nobody was shown the page, so nobody can pay it.
    log.error({ err: (e as Error).message, orderId, paymentId: row.id }, 'razorpay: could not open a payment link');
    await prisma.payment.updateMany({ where: { id: row.id, status: PaymentStatus.PENDING }, data: { status: PaymentStatus.FAILED, errorMessage: (e as Error).message } }).catch(() => {});
    throw new OnlinePaymentError('We could not open the payment page. No money was taken. Please try again, or take cash.', 502);
  }
}

/**
 * The rider took cash, the order was closed or paid another way, or a phone order may no longer be paid, while the
 * payment page was still open: close the page so the customer cannot pay twice or for nothing. If Razorpay refuses, the payment may just have been made; the job looks again.
 */
export async function closeUnneededLink(paymentId: string): Promise<void> {
  const p = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { order: { select: { status: true, source: true, codCollection: { select: { status: true } }, phoneOrder: { select: { closedReason: true, expiresAt: true } } } } },
  });
  if (!p?.gatewayLinkId || p.status !== PaymentStatus.PENDING) return;
  if (linkEnds(p) < Date.now()) return void (await markEnded(p.id, 'Payment page expired unpaid.'));
  const { status, source, codCollection: cash, phoneOrder: phone } = p.order;
  const needed = source === 'PHONE'
    ? PAYABLE_STATUSES.includes(status) && !!phone && !phone.closedReason && phone.expiresAt > new Date() && !(await orderUnavailable(p.orderId))
    : !CLOSED_STATUSES.includes(status) && (!cash || cash.status === 'PENDING_COLLECTION');
  if (!needed) await cancelLink(p);
}

/** When Razorpay itself ends the page. Unknown counts as never. */
const linkEnds = (p: Pick<Payment, 'providerData'>) => (p.providerData as { expireAt?: number } | null)?.expireAt ?? Infinity;

const markEnded = (id: string, errorMessage: string) =>
  prisma.payment.updateMany({ where: { id, status: PaymentStatus.PENDING }, data: { status: PaymentStatus.FAILED, errorMessage } });

/** Leaves the row open when Razorpay refuses or cannot be reached: the customer may just have paid. */
async function cancelLink(p: Payment): Promise<void> {
  try {
    const owner = await resolveRazorpayForPayment(p);
    if (!owner) return;
    await razorpayRequest(owner.creds, 'POST', `/payment_links/${p.gatewayLinkId}/cancel`);
    await markEnded(p.id, 'Payment page closed: no longer needed.');
  } catch (e) {
    log.warn({ paymentId: p.id, err: (e as Error).message }, 'razorpay: payment link not closed');
  }
}

// ── Phone orders ─────────────────────────────────────────────────────────────

const openLinks = (orderId: string) =>
  prisma.payment.findMany({ where: { orderId, providerName: 'razorpay', status: PaymentStatus.PENDING, gatewayLinkId: { not: null } }, orderBy: { createdAt: 'desc' } });

/**
 * Close an order's payment pages before the order itself. True when none is left open. The caller asks Razorpay again
 * afterwards: a page that would not close may have been paid.
 */
export async function closePaymentLinks(orderId: string, recheck: () => Promise<unknown>): Promise<boolean> {
  const links = await openLinks(orderId);
  if (!links.length) return true;
  for (const p of links) await cancelLink(p);
  await recheck();
  return (await openLinks(orderId)).length === 0;
}

/** Look for a payment on an open page and close the page when it is no longer wanted. */
export async function checkPaymentLink(paymentId: string, source: string): Promise<void> {
  if ((await reconcileRazorpayPayment(paymentId, source)).state === 'UNPAID') await closeUnneededLink(paymentId);
}

/** The account whose payment links Razorpay texts to customers. Live keys only: texts in test mode are not documented. */
export async function linkTextAccount(restaurantId: string, forOrder?: boolean): Promise<RazorpayOwner | null> {
  if ((forOrder ?? (await inTestMode())) || (await checkoutGateway(restaurantId, false)) !== 'RAZORPAY') return null;
  const owner = await resolveRazorpayForNew(restaurantId, false);
  return owner?.creds.keyId.startsWith('rzp_live_') ? owner : null;
}

/** Razorpay refuses a page that ends in less than 15 minutes. When ours ends sooner, the per-minute job closes it. */
const linkEndFor = (expiresAt: Date) => Math.max(expiresAt.getTime(), Date.now() + 16 * 60_000);

const failure = (e: unknown) => (e instanceof RazorpayApiError ? `Razorpay ${e.status ?? 'unreachable'} ${e.code ?? ''}`.trim() : (e as Error).name);

/**
 * Razorpay texts its payment page to the caller: the open page again, or a new one. False when the text did not go out.
 * Razorpay gets the number, the amount, the restaurant's name and the order code, and our row ids.
 * Its own error words are not logged, because they may repeat the number.
 */
export async function textPaymentLink(
  owner: RazorpayOwner,
  o: { orderId: string; code: string; total: Payment['amount']; restaurantName: string; phone: string; expiresAt: Date; callbackUrl: string },
): Promise<boolean> {
  const open = (await openLinks(o.orderId)).find((p) => linkEnds(p) > Date.now());
  if (open) {
    try {
      const holder = await resolveRazorpayForPayment(open);
      if (!holder) return false;
      const { success } = await razorpayRequest<{ success?: boolean }>(holder.creds, 'POST', `/payment_links/${open.gatewayLinkId}/notify_by/sms`);
      if (success) await prisma.payment.updateMany({ where: { id: open.id, status: PaymentStatus.PENDING }, data: { providerData: { link: true, expireAt: linkEnds(open), texted: true } } });
      return success === true;
    } catch (e) {
      log.warn({ paymentId: open.id, err: failure(e) }, 'razorpay: payment link not texted again');
      return false;
    }
  }

  const amount = decimalToPaise(o.total);
  const expireAt = linkEndFor(o.expiresAt);
  // Saved first and marked as a link: if the answer is lost, the job finds the page by this row's id.
  const row = await prisma.payment.create({
    data: {
      orderId: o.orderId, method: PaymentMethod.RAZORPAY, status: PaymentStatus.PENDING, amount: o.total, currency: 'INR', providerName: 'razorpay',
      credentialOwnerId: owner.ownerId, gatewayKeyId: owner.creds.keyId, providerData: { link: true, expireAt, texted: false },
    },
  });
  try {
    const link = Link.parse(
      await razorpayRequest<unknown>(owner.creds, 'POST', '/payment_links', {
        body: {
          amount,
          currency: 'INR',
          accept_partial: false,
          expire_by: Math.floor(expireAt / 1000),
          reference_id: row.id,
          description: `${o.restaurantName} order ${o.code}`,
          customer: { contact: o.phone },
          notify: { sms: true, email: false },
          reminder_enable: false,
          callback_url: o.callbackUrl,
          callback_method: 'get',
          notes: { orderId: o.orderId, paymentId: row.id },
        },
      }),
    );
    await prisma.payment.updateMany({ where: { id: row.id, gatewayLinkId: null }, data: { gatewayLinkId: link.id } });
    await prisma.payment.updateMany({ where: { id: row.id, status: PaymentStatus.PENDING }, data: { providerData: { link: true, expireAt, texted: true } } });
    await closeUnneededLink(row.id); // the order may have been closed meanwhile
    return true;
  } catch (e) {
    log.error({ orderId: o.orderId, paymentId: row.id, err: failure(e) }, 'razorpay: payment link not texted');
    // A clear refusal means there is no page to look for.
    if (e instanceof RazorpayApiError && e.definite) {
      await prisma.payment.updateMany({ where: { id: row.id, gatewayLinkId: null }, data: { status: PaymentStatus.FAILED, errorMessage: failure(e), providerData: { texted: false } } });
    }
    return false;
  }
}

/** "More time" for the texted page too. When Razorpay does not take it, that page ends as planned and staff see it ended. */
export async function extendPaymentLinks(orderId: string, expiresAt: Date): Promise<void> {
  for (const p of await openLinks(orderId)) {
    const expireAt = linkEndFor(expiresAt);
    if (expireAt <= linkEnds(p)) continue;
    try {
      const owner = await resolveRazorpayForPayment(p);
      if (!owner) continue;
      await razorpayRequest(owner.creds, 'PATCH', `/payment_links/${p.gatewayLinkId}`, { body: { expire_by: Math.floor(expireAt / 1000) } });
      await prisma.payment.updateMany({ where: { id: p.id, status: PaymentStatus.PENDING }, data: { providerData: { ...(p.providerData as object), expireAt } } });
    } catch (e) {
      log.warn({ paymentId: p.id, err: failure(e) }, 'razorpay: payment link not extended');
    }
  }
}

/** What became of the newest text for an order; null when none was tried. ENDED: its page no longer works. */
export function linkTextState(payments: Payment[], now = Date.now()): 'SENT' | 'FAILED' | 'ENDED' | null {
  const texted = (p: Payment) => (p.providerData as { texted?: boolean } | null)?.texted;
  const last = payments.filter((p) => texted(p) !== undefined).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (!last) return null;
  if (!texted(last)) return 'FAILED';
  return last.status === PaymentStatus.PENDING && linkEnds(last) > now ? 'SENT' : 'ENDED';
}
