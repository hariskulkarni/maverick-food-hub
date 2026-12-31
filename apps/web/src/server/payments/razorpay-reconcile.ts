/**
 * Razorpay payment outcomes. Webhooks, browser callbacks, polls and the job all end here.
 *
 *   reconcileRazorpayPayment  asks Razorpay what happened, using the account that took the payment
 *   captureRazorpayPayment    the only code that may record money, under the Order lock
 *   settleRazorpayPayment     what follows a capture (release, close the cash record, or refund); safe to repeat
 *
 * No gateway call is made while a lock is held. A crash between the steps is finished by the per-minute job.
 */
import { OrderStatus, PaymentStatus, Prisma, type Payment } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { log } from '../log';
import { phoneMoneyTooLate } from '../phone-order-rules';
import { decimalToPaise } from '../pg/money';
import { releaseOrderBenefitsOnCancel } from '../order-benefits';
import { RazorpayApiError, razorpayRequest } from './razorpay-api';
import { resolveRazorpayForPayment, type RazorpayOwner } from './razorpay-creds';
import { releaseOrderAfterCapture, settleCodCollection } from './reconcile';

export type RazorpayState = 'CAPTURED' | 'PENDING' | 'UNPAID' | 'UNKNOWN';

/** An online order in one of these still waits for its money. */
export const PAYABLE_STATUSES: OrderStatus[] = [OrderStatus.PAYMENT_PENDING, OrderStatus.PAYMENT_FAILED];
/** Money that arrives for an order in one of these must go back. */
export const CLOSED_STATUSES: OrderStatus[] = [
  OrderStatus.CANCELLED,
  OrderStatus.CANCELLED_BY_CUSTOMER,
  OrderStatus.CANCELLED_BY_RESTAURANT,
  OrderStatus.CANCELLED_BY_ADMIN,
  OrderStatus.REFUND_PENDING,
  OrderStatus.REFUND_INITIATED,
  OrderStatus.REFUNDED,
];
class KeysUnusable extends Error {}
/** Start of Payment.errorMessage while Razorpay holds money we refused to accept. The attention count looks for it. */
export const NOT_ACCEPTED = 'Payment not accepted: ';
const MONEY_IN: PaymentStatus[] = [PaymentStatus.CAPTURED, PaymentStatus.REFUNDED];

const GatewayPayment = z.object({
  id: z.string().min(1),
  order_id: z.string().nullish(),
  amount: z.number().int(),
  currency: z.string(),
  status: z.string(),
  fee: z.number().int().nullish(),
  tax: z.number().int().nullish(),
});
type GatewayPayment = z.infer<typeof GatewayPayment>;
const PaymentList = z.object({ items: z.array(GatewayPayment) });
const LinkPayment = z.object({ payment_id: z.string().min(1) });
const Link = z.object({
  id: z.string(),
  status: z.string(),
  reference_id: z.string().nullish(),
  order_id: z.string().nullish(),
  payments: z.union([z.array(LinkPayment), LinkPayment]).nullish(),
});
const LinkList = z.object({ payment_links: z.array(z.object({ id: z.string().startsWith('plink_'), reference_id: z.string().nullish() })) });

/** Paid through a Payment Link, also while Razorpay's answer with the link's id is still missing. */
export const isLinkRow = (p: Pick<Payment, 'gatewayLinkId' | 'providerData'>) => !!p.gatewayLinkId || (p.providerData as { link?: boolean } | null)?.link === true;

/** Every payment Razorpay holds for this attempt. Throws when that cannot be known. */
async function gatewayPayments(owner: RazorpayOwner, p: Payment): Promise<GatewayPayment[]> {
  const get = (path: string) => razorpayRequest<unknown>(owner.creds, 'GET', path);
  const ofOrder = async (id: string) => {
    const { items } = PaymentList.parse(await get(`/orders/${id}/payments`));
    if (items.some((i) => i.order_id !== id)) throw new Error('Razorpay listed a payment of another order');
    return items;
  };
  if (!p.gatewayLinkId) return ofOrder(p.providerRef!);

  const link = Link.parse(await get(`/payment_links/${p.gatewayLinkId}`));
  // A second payment on one link has its own row, so the link may carry the id of its sibling.
  const maker = link.id === p.gatewayLinkId && link.reference_id ? await prisma.payment.findUnique({ where: { id: link.reference_id }, select: { orderId: true } }) : null;
  if (maker?.orderId !== p.orderId) throw new Error('This Razorpay payment link was not made for this order');
  const ids = [link.payments ?? []].flat().map((x) => x.payment_id);
  if (link.status === 'paid' && !ids.length) throw new Error('Razorpay says the link is paid but names no payment');
  // The link names successful payments only. One still with the bank shows on its order, when Razorpay tells us that.
  const onOrder = link.order_id && link.status !== 'paid' ? await ofOrder(link.order_id) : [];
  const listed = await Promise.all(ids.filter((id) => !onOrder.some((o) => o.id === id)).map(async (id) => GatewayPayment.parse(await get(`/payments/${id}`))));
  if (['cancelled', 'expired'].includes(link.status)) {
    await prisma.payment.updateMany({ where: { id: p.id, status: PaymentStatus.PENDING }, data: { status: PaymentStatus.FAILED, errorMessage: 'Payment page ended unpaid.' } });
  }
  return [...onOrder, ...listed];
}

const LINK_REPLY_MS = 30_000; // longer than one gateway call may take

/** Razorpay's answer to "make a link" was lost: is there one? Null when there is none; throws while that is not certain. */
async function findLostLink(owner: RazorpayOwner, p: Payment): Promise<string | null> {
  const { payment_links } = LinkList.parse(await razorpayRequest<unknown>(owner.creds, 'GET', `/payment_links?reference_id=${encodeURIComponent(p.id)}`));
  const link = payment_links.find((l) => l.reference_id === p.id);
  if (link) await prisma.payment.updateMany({ where: { id: p.id, gatewayLinkId: null }, data: { gatewayLinkId: link.id } });
  else if (Date.now() - p.createdAt.getTime() < LINK_REPLY_MS) throw new Error('the payment link may still be being made');
  return link?.id ?? null;
}

/**
 * Ask Razorpay about one of our payments and record the answer.
 * UNPAID is the only answer that allows closing the order. UNKNOWN means nothing was learned or changed.
 */
export async function reconcileRazorpayPayment(paymentId: string, source: string): Promise<{ state: RazorpayState }> {
  let payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.providerName !== 'razorpay') return { state: 'UNKNOWN' };
  // The gateway never answered with an order, so no browser ever got something to pay.
  if (!isLinkRow(payment) && !payment.providerRef?.startsWith('order_')) return { state: 'UNPAID' };

  let seen: GatewayPayment[];
  try {
    const owner = await resolveRazorpayForPayment(payment);
    if (!owner) throw new KeysUnusable('no usable keys for the account that took this payment');
    if (!payment.gatewayLinkId && isLinkRow(payment)) {
      const gatewayLinkId = await findLostLink(owner, payment);
      if (!gatewayLinkId) {
        await touch(paymentId);
        return { state: 'UNPAID' };
      }
      payment = { ...payment, gatewayLinkId };
    }
    seen = await gatewayPayments(owner, payment);
    const expected = decimalToPaise(payment.amount);
    const authorized = seen.find((s) => s.status === 'authorized' && s.amount === expected && s.currency === 'INR');
    if (authorized && !seen.some((s) => s.status === 'captured') && (await wantsMoney(payment))) {
      // The refetch below decides, whatever this call answered: Razorpay may have captured by itself.
      await razorpayRequest(owner.creds, 'POST', `/payments/${authorized.id}/capture`, { body: { amount: expected, currency: 'INR' } }).catch((e) =>
        log.warn({ paymentId, err: (e as Error).message }, 'razorpay: capture request not confirmed'),
      );
      seen = await gatewayPayments(owner, payment);
    }
  } catch (e) {
    log.warn({ paymentId, source, err: (e as Error).message }, 'razorpay reconcile: outcome unknown, nothing changed');
    if (e instanceof KeysUnusable || (e instanceof RazorpayApiError && (e.status === 401 || e.status === 403))) await alertKeysUnusable(payment);
    await touch(paymentId);
    return { state: 'UNKNOWN' };
  }

  let mismatch = false;
  for (const s of seen.filter((x) => x.status === 'captured')) {
    const { outcome } = await captureRazorpayPayment(paymentId, {
      gatewayPaymentId: s.id,
      gatewayOrderId: s.order_id ?? null,
      amountPaise: s.amount,
      currency: s.currency,
      feePaise: s.fee ?? null,
      taxPaise: s.tax ?? null,
      source,
    });
    mismatch ||= outcome === 'MISMATCH';
  }

  if (!mismatch) {
    // The refused money is no longer there: it was refunded in the Dashboard.
    await prisma.payment.updateMany({ where: { id: paymentId, errorMessage: { startsWith: NOT_ACCEPTED } }, data: { errorMessage: null } });
  }
  const row = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (MONEY_IN.includes(row.status) || row.extraCapturedAt) return { state: 'CAPTURED' };
  if (seen.some((s) => s.status === 'authorized')) {
    await prisma.payment.updateMany({
      where: { id: paymentId, status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] } },
      data: { status: PaymentStatus.AUTHORIZED },
    });
  } else if (row.status === PaymentStatus.AUTHORIZED) {
    // The authorisation lapsed or was reversed; the customer may try again.
    await prisma.payment.updateMany({ where: { id: paymentId, status: PaymentStatus.AUTHORIZED }, data: { status: PaymentStatus.PENDING } });
  }
  await touch(paymentId);
  const inFlight = seen.some((s) => s.status === 'authorized' || s.status === 'created');
  return { state: mismatch || inFlight ? 'PENDING' : 'UNPAID' };
}

/** `updatedAt` doubles as "last checked", which orders the job's queue. */
const touch = (paymentId: string) => prisma.payment.updateMany({ where: { id: paymentId }, data: { updatedAt: new Date() } });

/** Should an authorised payment be captured? Only while the order still needs this money. */
async function wantsMoney(p: { orderId: string }): Promise<boolean> {
  const o = await prisma.order.findUniqueOrThrow({ where: { id: p.orderId }, select: { status: true, paymentMethod: true, payments: { select: { status: true } } } });
  if (o.payments.some((x) => MONEY_IN.includes(x.status))) return false;
  return o.paymentMethod === 'COD' ? !CLOSED_STATUSES.includes(o.status) : PAYABLE_STATUSES.includes(o.status);
}

export interface RazorpayCaptureFacts {
  gatewayPaymentId: string;
  gatewayOrderId: string | null;
  amountPaise: number;
  currency: string;
  feePaise: number | null;
  taxPaise: number | null;
  source: string;
}

/**
 * Record one payment that a server-side fetch showed as captured.
 *   CAPTURED  it paid the order (or arrived after cancellation: extraCapturedAt is set and it goes back)
 *   EXTRA     the order was already paid: kept apart, never CAPTURED, and it goes back
 *   ALREADY   seen before
 *   MISMATCH  wrong order, amount or currency: nothing recorded as paid, operators told
 */
export async function captureRazorpayPayment(
  paymentId: string,
  facts: RazorpayCaptureFacts,
): Promise<{ outcome: 'CAPTURED' | 'EXTRA' | 'ALREADY' | 'MISMATCH' }> {
  const { orderId } = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { orderId: true } });
  const result = await prisma.$transaction(
    async (tx) => {
      const [order] = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT "status" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const rows = await tx.payment.findMany({ where: { orderId } });
      const row = rows.find((r) => r.id === paymentId)!;
      const known = await tx.payment.findFirst({ where: { providerName: 'razorpay', gatewayPaymentId: facts.gatewayPaymentId } });
      if (known?.orderId === orderId) return { outcome: 'ALREADY' as const, id: known.id };

      const expected = decimalToPaise(row.amount);
      const wrong = known
        ? 'this Razorpay payment already belongs to another order'
        : !row.gatewayLinkId && facts.gatewayOrderId !== row.providerRef
          ? 'it was made for a different Razorpay order'
          : facts.currency !== 'INR' || facts.amountPaise !== expected
            ? `Razorpay reported ${facts.amountPaise} paise ${facts.currency}, expected ${expected} paise INR`
            : null;
      if (wrong) {
        await tx.payment.updateMany({ where: { id: paymentId, status: { notIn: MONEY_IN } }, data: { errorMessage: `${NOT_ACCEPTED}${wrong}. Razorpay payment ${facts.gatewayPaymentId}.` } });
        return { outcome: 'MISMATCH' as const, id: paymentId, wrong, row };
      }

      const paid = rows.some((r) => MONEY_IN.includes(r.status));
      const now = new Date();
      const data = {
        status: paid ? PaymentStatus.AUTHORIZED : PaymentStatus.CAPTURED,
        extraCapturedAt: paid || CLOSED_STATUSES.includes(order.status) ? now : null,
        gatewayPaymentId: facts.gatewayPaymentId,
        gatewayFeePaise: facts.feePaise,
        gatewayTaxPaise: facts.taxPaise,
        errorMessage: paid ? 'Paid twice: the order was already paid. This payment is being refunded.' : null,
        providerData: { _capturedAt: now.toISOString(), _captureSource: facts.source },
      };
      // One row per gateway payment: a second payment on the same Razorpay order gets its own.
      const saved = row.gatewayPaymentId
        ? await tx.payment.create({
            data: {
              ...data,
              orderId,
              method: row.method,
              amount: row.amount,
              currency: row.currency,
              providerName: row.providerName,
              providerRef: row.providerRef,
              gatewayKeyId: row.gatewayKeyId,
              credentialOwnerId: row.credentialOwnerId,
              gatewayLinkId: row.gatewayLinkId,
            },
          })
        : await tx.payment.update({ where: { id: paymentId }, data });
      return { outcome: paid ? ('EXTRA' as const) : ('CAPTURED' as const), id: saved.id };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }, // reads after the lock must see the previous holder's commit
  );

  if (result.outcome === 'MISMATCH') {
    log.error({ paymentId, orderId, reason: result.wrong }, 'razorpay capture: evidence does not match, not recorded as paid');
    await alertOperators(result.row, 'capture.mismatch', 'Razorpay took a payment that does not match its order', `The customer was charged, but ${result.wrong}. The order was not marked paid. Check payment ${facts.gatewayPaymentId} in the Razorpay Dashboard and refund it there if needed.`);
  } else {
    log.info({ paymentId: result.id, orderId, outcome: result.outcome, source: facts.source }, 'razorpay capture');
    await settleRazorpayPayment(result.id);
  }
  return { outcome: result.outcome };
}

/** Finish what a recorded capture calls for. Never throws; the job calls it again for anything left over. */
export async function settleRazorpayPayment(paymentId: string): Promise<void> {
  try {
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { order: { select: { status: true, paymentMethod: true, source: true } } } });
    if (p.providerName !== 'razorpay' || p.status === PaymentStatus.REFUNDED) return;
    let extra = p.extraCapturedAt != null;
    if (!extra && p.status !== PaymentStatus.CAPTURED) return;

    if (!extra && p.order.source === 'PHONE' && PAYABLE_STATUSES.includes(p.order.status)) {
      const at = (p.providerData as { _capturedAt?: string } | null)?._capturedAt;
      const late = await phoneMoneyTooLate(p.orderId, at ? new Date(at) : p.updatedAt);
      if (late) {
        const { transitionOrder } = await import('../orders');
        await transitionOrder(p.orderId, OrderStatus.CANCELLED_BY_ADMIN, { from: p.order.status, note: late, phoneClosed: 'EXPIRED' });
        p.order.status = OrderStatus.CANCELLED_BY_ADMIN; // the money goes back just below
      }
    }
    if (!extra && CLOSED_STATUSES.includes(p.order.status) && (await neverReleased(p))) {
      // Cancelled in the moment between recording the money and releasing the order.
      if (!(await markLate(p))) return;
      extra = true;
    }
    if (extra) {
      const { autoRefundRazorpay } = await import('../razorpay/refunds');
      return await autoRefundRazorpay(p.id, p.status === PaymentStatus.CAPTURED ? 'LATE_CAPTURE' : 'EXTRA_CAPTURE');
    }
    if (p.order.paymentMethod === 'COD') {
      const { cashAlreadyTaken } = await settleCodCollection(p.orderId, Number(p.amount), null, 'Razorpay');
      if (cashAlreadyTaken) {
        await alertOperators(p, 'cod.paid_twice', 'A cash order was also paid online', 'The rider recorded cash for this order and the customer also paid by Razorpay link. Ask the rider, then refund whichever payment was not meant.');
      }
    } else if (PAYABLE_STATUSES.includes(p.order.status) || p.order.status === OrderStatus.RECEIVED) {
      await releaseOrderAfterCapture(p.orderId, 'Payment captured (Razorpay)');
    }
  } catch (e) {
    log.error({ paymentId, err: (e as Error).message }, 'razorpay settle: failed, the job will try again');
  }
}

/** Closed without ever reaching the kitchen. An order cancelled after that is refunded by whoever cancelled it. */
async function neverReleased(p: { orderId: string; order: { paymentMethod: string } }): Promise<boolean> {
  if (p.order.paymentMethod === 'COD') return false;
  return (await prisma.orderStatusEvent.count({ where: { orderId: p.orderId, status: OrderStatus.RECEIVED } })) === 0;
}

/**
 * The cancellation saw a paid order and kept the wallet and points share for the refund flow. The money goes
 * back as a late payment instead, so that share is given back here. False when somebody already refunded this payment by hand.
 */
async function markLate(p: { id: string; orderId: string }): Promise<boolean> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${p.orderId} FOR UPDATE`;
      if (await tx.refund.count({ where: { paymentId: p.id, status: { not: 'FAILED' } } })) return false;
      await tx.payment.updateMany({ where: { id: p.id, status: PaymentStatus.CAPTURED, extraCapturedAt: null }, data: { extraCapturedAt: new Date() } });
      await releaseOrderBenefitsOnCancel(tx, p.orderId);
      return true;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}

/** Nobody can pay, be checked or be refunded on this account until its keys are fixed. One email a day per account. */
async function alertKeysUnusable(p: Payment): Promise<void> {
  const ownerId = p.credentialOwnerId ?? 'platform';
  try {
    const { alertOperators: send } = await import('../razorpay/shared');
    await send({
      ownerId,
      kind: 'keys.unusable',
      entityId: ownerId,
      windowMin: 24 * 60,
      subject: 'Razorpay keys stopped working while payments are open',
      body: 'Razorpay refuses the saved keys of this account, or they cannot be read. Orders waiting for payment on it stay open, because we cannot tell whether they were paid. Open the Razorpay settings and enter working keys of the same Razorpay account. The open payments are then checked automatically.',
    });
  } catch (e) {
    log.error({ ownerId, err: (e as Error).message }, 'razorpay: keys alert failed');
  }
}

async function alertOperators(p: Pick<Payment, 'id' | 'credentialOwnerId' | 'orderId'>, kind: string, subject: string, body: string): Promise<void> {
  const [{ alertOperators: send }, order] = await Promise.all([
    import('../razorpay/shared'),
    prisma.order.findUnique({ where: { id: p.orderId }, select: { code: true } }),
  ]);
  await send({ ownerId: p.credentialOwnerId, kind, entityId: p.id, subject: `${subject} (${order?.code ?? p.orderId})`, body, windowMin: 24 * 60 });
}
