/**
 * Paying a cash order at the door by Razorpay. The rider's phone shows a Razorpay-hosted payment page
 * (a Payment Link); capture closes the cash record. The amount is always the order total.
 */
import { PaymentMethod, PaymentStatus } from '@prisma/client';
import { z } from 'zod';
import { brand } from '@/lib/brand';
import { prisma } from '../db';
import { log } from '../log';
import { decimalToPaise } from '../pg/money';
import { OnlinePaymentError, type OnlinePaymentSession } from './online';
import { RAZORPAY_MIN_PAISE } from './razorpay';
import { razorpayRequest } from './razorpay-api';
import { resolveRazorpayForNew, resolveRazorpayForPayment } from './razorpay-creds';
import { CLOSED_STATUSES, reconcileRazorpayPayment } from './razorpay-reconcile';

const LINK_MS = 20 * 60_000; // Razorpay's minimum life is 15 minutes
const OPENING_MS = 20_000;

const Link = z.object({ id: z.string().startsWith('plink_'), short_url: z.string().startsWith('https://'), amount: z.number().int() });
const LinkData = z.object({ shortUrl: z.string(), expireAt: z.number() });

/** Open (or show again) the payment page for a cash order. */
export async function startRazorpayDoorPayment(orderId: string): Promise<OnlinePaymentSession> {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { id: true, code: true, total: true, branch: { select: { restaurantId: true } }, payments: { where: { providerName: 'razorpay' }, select: { id: true } } },
  });
  const owner = await resolveRazorpayForNew(order.branch.restaurantId);
  if (!owner) throw new OnlinePaymentError('Online payment is not available for this restaurant right now.', 503);
  const amount = decimalToPaise(order.total);
  if (amount < RAZORPAY_MIN_PAISE) throw new OnlinePaymentError('Online payment needs an order of at least ₹1.');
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
 * The rider took cash, or the order was closed, while the payment page was still open: close the page so the
 * customer cannot pay twice. If Razorpay refuses, the payment may just have been made; the job looks again.
 */
export async function closeUnneededLink(paymentId: string): Promise<void> {
  const p = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { order: { select: { status: true, codCollection: { select: { status: true } } } } },
  });
  if (!p?.gatewayLinkId || p.status !== PaymentStatus.PENDING) return;
  const close = (errorMessage: string) =>
    prisma.payment.updateMany({ where: { id: p.id, status: PaymentStatus.PENDING }, data: { status: PaymentStatus.FAILED, errorMessage } });
  const data = LinkData.safeParse(p.providerData);
  if (data.success && data.data.expireAt < Date.now()) return void (await close('Payment page expired unpaid.'));
  const cash = p.order.codCollection;
  if (!CLOSED_STATUSES.includes(p.order.status) && (!cash || cash.status === 'PENDING_COLLECTION')) return;
  try {
    const owner = await resolveRazorpayForPayment(p);
    if (!owner) return;
    await razorpayRequest(owner.creds, 'POST', `/payment_links/${p.gatewayLinkId}/cancel`);
    await close('Payment page closed: no longer needed.');
  } catch (e) {
    log.warn({ paymentId, err: (e as Error).message }, 'razorpay: payment link not closed');
  }
}
