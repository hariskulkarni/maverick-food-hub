/**
 * Razorpay refunds: reserve, submit, confirm.
 *
 *   reserve  PENDING row under the Order lock, so the cap is held before any money moves
 *   submit   POST with the Refund id as idempotency key, receipt and note; the body depends only on the row
 *   confirm  webhook or sweep matches Razorpay's refund entity back to the row
 *
 * An unknown outcome (timeout, 5xx, conflict) leaves the row PENDING. The sweep then lists the payment's
 * refunds first and submits again, with the same key and body, only when ours is not there.
 */
import { OrderStatus, PaymentStatus, Prisma, RefundDestination, RefundStatus, type Payment } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { log } from '../log';
import { paidTwice } from '@/lib/checkout-helpers';
import { transitionOrder } from '../orders';
import { giveBackWalletAndPoints, walletRestoredForOrder } from '../order-benefits';
import { decimalToPaise, paiseToInrString } from '../pg/money';
import { RazorpayApiError, razorpayRequest } from '../payments/razorpay-api';
import { resolveRazorpayForPayment, type RazorpayOwner } from '../payments/razorpay-creds';
import { RefundError } from '../refund-error';
import { alertOperators, gatewayPaymentIdOf, ownedPayment } from './shared';
import { changed } from '../changes';

type Tx = Prisma.TransactionClient;
type PaymentFacts = Pick<Payment, 'providerName' | 'status' | 'extraCapturedAt'>;

const RECEIVED: PaymentStatus[] = [PaymentStatus.CAPTURED, PaymentStatus.REFUNDED];
const RESUBMIT_AFTER_MS = 60_000;
const STUCK_AFTER_MS = 60 * 60_000;

const Entity = z.object({
  id: z.string().min(1),
  payment_id: z.string().min(1),
  amount: z.number().int().positive(),
  status: z.enum(['pending', 'processed', 'failed']),
  receipt: z.string().nullish(),
  notes: z.unknown().optional(), // [] when empty, an object otherwise
  acquirer_data: z.unknown().optional(),
});
type Entity = z.infer<typeof Entity>;
const STATUS = { pending: RefundStatus.PENDING, processed: RefundStatus.COMPLETED, failed: RefundStatus.FAILED } as const;

const field = (o: unknown, k: string): string | null => {
  const v = o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : null;
  return typeof v === 'string' && v ? v : null;
};

// ── Order money ─────────────────────────────────────────────────────────────

/** Razorpay money that never paid for the order (paid twice, or never captured). Its refunds leave the order's cap alone. */
export const isOutsideOrder = (p: PaymentFacts | null | undefined): boolean =>
  p?.providerName === 'razorpay' && (p.extraCapturedAt != null || !RECEIVED.includes(p.status));

/** The same rule as a query filter. */
export const COUNTS_TOWARDS_ORDER_CAP: Prisma.RefundWhereInput = {
  status: { not: RefundStatus.FAILED },
  NOT: { payment: { is: { providerName: 'razorpay', OR: [{ extraCapturedAt: { not: null } }, { status: { notIn: RECEIVED } }] } } },
};

/**
 * What Razorpay actually delivered for an online order, or null when the order total is the right cap
 * (cash orders, or an order another gateway paid).
 */
export function razorpayReceived(o: { paymentMethod: string; payments: (PaymentFacts & { amount: unknown })[] }): number | null {
  if (o.paymentMethod === 'COD' || !o.payments.some((p) => p.providerName === 'razorpay')) return null;
  const paid = o.payments.filter((p) => RECEIVED.includes(p.status) && !isOutsideOrder(p));
  if (paid.some((p) => p.providerName !== 'razorpay')) return null;
  return paid.reduce((s, p) => s + Number(p.amount), 0);
}

export async function lockOrder(tx: Tx, orderId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
}

export async function orderPot(db: Tx, orderId: string) {
  const order = await db.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { payments: true, codCollection: true, refunds: { include: { payment: true } } },
  });
  const wallet = (await walletRestoredForOrder(db, orderId)) ? 0 : decimalToPaise(order.walletApplied);
  const total = decimalToPaise(order.total);
  const received = razorpayReceived(order);
  const twice = decimalToPaise(paidTwice(order).toFixed(2));
  const base = (received === null ? total : Math.min(total, Math.round(received * 100))) + wallet + twice;
  const counted = order.refunds.filter((r) => !isOutsideOrder(r.payment));
  const sum = (s: RefundStatus[]) => counted.filter((r) => s.includes(r.status)).reduce((n, r) => n + decimalToPaise(r.amount), 0);
  const given = sum([RefundStatus.PENDING, RefundStatus.COMPLETED]);
  return {
    order,
    base,
    left: base - given,
    /** Only money paid twice went back so far: the order itself is not refunded. */
    onlyExtra: twice > 0 && given <= twice,
    done: !order.refunds.some((r) => r.status === RefundStatus.PENDING) && sum([RefundStatus.COMPLETED]) >= base,
  };
}

/** Walk the order through the refund funnel. Best effort: the Refund row is the record of the money. */
async function advanceOrder(paymentId: string, actorId?: string | null): Promise<void> {
  try {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const { order, base, done, onlyExtra } = await orderPot(prisma, payment.orderId);
    if (onlyExtra) return;
    const inFunnel = order.status === OrderStatus.REFUND_PENDING || order.status === OrderStatus.REFUND_INITIATED;
    // Refunding an extra payment says nothing about an order that is otherwise live or still owed its own refund.
    if (isOutsideOrder(payment) && ((!inFunnel && !order.status.startsWith('CANCELLED')) || (base > 0 && !done))) return;
    if (order.status === OrderStatus.REFUNDED) return;
    const opts = { actorId: actorId ?? undefined, note: 'Razorpay refund' };
    if (!inFunnel) await transitionOrder(order.id, OrderStatus.REFUND_PENDING, opts);
    await transitionOrder(order.id, done ? OrderStatus.REFUNDED : OrderStatus.REFUND_INITIATED, opts);
  } catch (e) {
    log.warn({ err: (e as Error).message, paymentId }, 'razorpay refund: order status not advanced (refund itself is recorded)');
  }
}

/** A payment is REFUNDED only when its own completed refunds cover it. Caller holds the Order lock. */
async function settlePayment(tx: Tx, paymentId: string): Promise<void> {
  const p = await tx.payment.findUniqueOrThrow({
    where: { id: paymentId },
    include: { refunds: { where: { status: RefundStatus.COMPLETED, destination: RefundDestination.ORIGINAL_PAYMENT } } },
  });
  if (p.status !== PaymentStatus.CAPTURED && !p.extraCapturedAt) return;
  if (p.refunds.reduce((n, r) => n + decimalToPaise(r.amount), 0) < decimalToPaise(p.amount)) return;
  await tx.payment.update({ where: { id: p.id }, data: { status: PaymentStatus.REFUNDED } });
}

// ── Reserve ─────────────────────────────────────────────────────────────────

const autoRefundId = (paymentId: string) => `rzauto_${paymentId}`;

/** Insert the PENDING row. `amountPaise: 'ALL'` is the automatic refund: whatever is left of this payment, once ever unless a person retries it. */
async function reserve(a: {
  paymentId: string;
  amountPaise: number | 'ALL';
  reason: string | null;
  actorId: string | null;
  retry?: boolean;
  /** The whole order is undone: its wallet money and points go back in the same transaction. */
  cancelled?: boolean;
}): Promise<string | null> {
  const { orderId } = await prisma.payment.findUniqueOrThrow({ where: { id: a.paymentId }, select: { orderId: true } });
  return prisma.$transaction(
    async (tx) => {
      await lockOrder(tx, orderId);
      const p = await tx.payment.findUniqueOrThrow({ where: { id: a.paymentId }, include: { refunds: true } });
      const auto = a.amountPaise === 'ALL';
      if (auto && !a.retry && p.refunds.some((r) => r.id === autoRefundId(p.id))) return null;
      if (a.cancelled) {
        // Any refund of this order, also one that failed, means a person is already handling it.
        if (await tx.refund.count({ where: { orderId } })) return null;
        await giveBackWalletAndPoints(tx, orderId);
      }
      if (!gatewayPaymentIdOf(p) || (p.status !== PaymentStatus.CAPTURED && !(p.extraCapturedAt && p.status !== PaymentStatus.REFUNDED))) {
        if (auto && p.status === PaymentStatus.REFUNDED) return null;
        throw new RefundError('Razorpay has not collected money for this payment, so there is nothing to refund.', 409);
      }
      const held = p.refunds.filter((r) => r.destination === RefundDestination.ORIGINAL_PAYMENT && r.status !== RefundStatus.FAILED);
      const left = decimalToPaise(p.amount) - held.reduce((n, r) => n + decimalToPaise(r.amount), 0);
      if (a.amountPaise === 'ALL') {
        if (left <= 0 || (a.retry && held.some((r) => r.status === RefundStatus.PENDING))) return null;
      } else {
        if (held.some((r) => r.status === RefundStatus.PENDING && !r.providerRef)) {
          throw new RefundError('A refund on this payment is still waiting for an answer from Razorpay. Wait for it to finish before sending another.', 409);
        }
        if (a.amountPaise < 100) throw new RefundError('Razorpay refunds must be at least ₹1.00.');
        const orderLeft = isOutsideOrder(p) ? left : (await orderPot(tx, orderId)).left;
        if (a.amountPaise > Math.min(left, orderLeft)) {
          throw new RefundError(`Refund exceeds what is left of this payment (₹${paiseToInrString(Math.max(0, Math.min(left, orderLeft)))}).`);
        }
      }
      const r = await tx.refund.create({
        data: {
          ...(auto ? { id: autoRefundId(p.id) + (a.retry ? `_${p.refunds.length + 1}` : '') } : {}),
          orderId,
          paymentId: p.id,
          amount: paiseToInrString(a.amountPaise === 'ALL' ? left : a.amountPaise),
          reason: a.reason,
          destination: RefundDestination.ORIGINAL_PAYMENT,
          status: RefundStatus.PENDING,
          providerData: { provider: 'razorpay' },
          createdById: a.actorId,
        },
      });
      return r.id;
    },
    { isolationLevel: 'ReadCommitted' }, // reads after the lock must see what the previous holder committed
  );
}

// ── Submit ──────────────────────────────────────────────────────────────────

async function submit(refundId: string, owner: RazorpayOwner): Promise<void> {
  const r = await prisma.refund.findUniqueOrThrow({ where: { id: refundId }, include: { payment: true } });
  if (r.status !== RefundStatus.PENDING || !r.payment) return;
  let entity: unknown;
  try {
    entity = await razorpayRequest<unknown>(owner.creds, 'POST', `/payments/${gatewayPaymentIdOf(r.payment)}/refund`, {
      headers: { 'X-Refund-Idempotency': r.id },
      body: { amount: decimalToPaise(r.amount), speed: 'normal', receipt: r.id, notes: { refundId: r.id } },
    });
  } catch (e) {
    // "Duplicate receipt" means an earlier try got through: the list will show it, so it is not a refusal.
    if (e instanceof RazorpayApiError && e.definite && !/duplicate receipt/i.test(e.message)) {
      await refuse(r.id, r.payment, owner.ownerId, e.message);
    } else {
      log.warn({ refundId, err: (e as Error).message }, 'razorpay refund: outcome unknown, left PENDING');
    }
    return;
  }
  const parsed = Entity.safeParse(entity);
  if (parsed.success) await applyEntity(r.payment, owner.ownerId, parsed.data);
  else log.error({ refundId }, 'razorpay refund: unreadable reply, left PENDING');
}

async function refuse(refundId: string, payment: Payment, ownerId: string, reason: string): Promise<void> {
  const { count } = await prisma.refund.updateMany({
    where: { id: refundId, status: RefundStatus.PENDING, providerRef: null },
    data: { status: RefundStatus.FAILED, providerData: { provider: 'razorpay', error: reason.slice(0, 300) } },
  });
  changed('money', { orderId: payment.orderId });
  if (count) await alertFailed(refundId, payment, ownerId, reason);
}

async function alertFailed(refundId: string, payment: Payment, ownerId: string, reason: string): Promise<void> {
  const order = await prisma.order.findUnique({ where: { id: payment.orderId }, select: { code: true } });
  await alertOperators({
    ownerId,
    kind: 'refund.failed',
    entityId: refundId,
    windowMin: 24 * 60,
    subject: `Razorpay refund failed for order ${order?.code ?? payment.orderId}`,
    body: `The refund did not go through, so the customer has not been paid back.\nReason from Razorpay: ${reason}\nFix the cause (for example, top up the Razorpay balance), then ${isOutsideOrder(payment) ? 'a super admin can send it again from the Refunds tab of the Razorpay screen' : 'send the refund again'}. It is not retried automatically.`,
  });
}

// ── Confirm ─────────────────────────────────────────────────────────────────

/** Record one Razorpay refund. Forward only: COMPLETED is final, and FAILED gives way only to COMPLETED. */
async function applyEntity(payment: Payment, ownerId: string, e: Entity): Promise<void> {
  const ours = field(e.notes, 'refundId') ?? e.receipt;
  const result = await prisma.$transaction(
    async (tx) => {
      await lockOrder(tx, payment.orderId);
      const rows = await tx.refund.findMany({ where: { paymentId: payment.id, destination: RefundDestination.ORIGINAL_PAYMENT } });
      const row =
        rows.find((r) => r.providerRef === e.id) ??
        rows.find((r) => !r.providerRef && r.id === ours && decimalToPaise(r.amount) === e.amount);
      const next = STATUS[e.status];
      const status = !row
        ? next
        : row.status === RefundStatus.COMPLETED || next === RefundStatus.PENDING
          ? row.status
          : next;
      const old = (row?.providerData ?? {}) as Prisma.JsonObject;
      const providerData = {
        ...old,
        provider: 'razorpay',
        arn: field(e.acquirer_data, 'arn') ?? field(e.acquirer_data, 'rrn') ?? field(e.acquirer_data, 'utr') ?? field(old, 'arn'),
        error: status === RefundStatus.FAILED ? (field(old, 'error') ?? 'Razorpay could not complete this refund.') : null,
      };
      const saved = row
        ? await tx.refund.update({ where: { id: row.id }, data: { status, providerRef: e.id, providerData } })
        : await tx.refund.create({
            data: {
              orderId: payment.orderId,
              paymentId: payment.id,
              amount: paiseToInrString(e.amount),
              reason: 'Refund made in the Razorpay Dashboard',
              destination: RefundDestination.ORIGINAL_PAYMENT,
              status,
              providerRef: e.id,
              providerData,
            },
          });
      if (status === RefundStatus.COMPLETED) await settlePayment(tx, payment.id);
      return { id: saved.id, status, changed: row?.status !== status };
    },
    { isolationLevel: 'ReadCommitted' },
  );
  if (result.changed) {
    changed('money', { orderId: payment.orderId });
    changed('orders', { orderId: payment.orderId });
  }
  if (result.status === RefundStatus.FAILED) {
    if (result.changed) await alertFailed(result.id, payment, ownerId, 'Razorpay reported the refund as failed.');
  } else {
    await advanceOrder(payment.id);
  }
}

/** Apply a refund the caller fetched from Razorpay. Refunds of another owner's payment, or of none of ours, are ignored. */
export async function applyRazorpayRefundEntity(owner: string, entity: unknown): Promise<void> {
  const e = Entity.parse(entity);
  const payment = await ownedPayment(owner, e.payment_id);
  if (payment) await applyEntity(payment, owner, e);
}

/** Record every refund Razorpay lists for a payment, whoever made it. Throws when the list cannot be read. */
async function applyListed(payment: Payment, gatewayId: string, owner: RazorpayOwner): Promise<Entity[]> {
  const { items } = z
    .object({ items: z.array(Entity) })
    .parse(await razorpayRequest<unknown>(owner.creds, 'GET', `/payments/${gatewayId}/refunds?count=100`));
  for (const e of items) if (e.payment_id === gatewayId) await applyEntity(payment, owner.ownerId, e);
  return items;
}

/** Ask Razorpay about one refund, sending it again when Razorpay has never seen it. Gateway trouble changes nothing. */
export async function recheckRazorpayRefund(refundId: string): Promise<{ status: RefundStatus }> {
  const r = await prisma.refund.findUnique({ where: { id: refundId }, include: { payment: true } });
  const payment = r?.payment;
  const gatewayId = payment && gatewayPaymentIdOf(payment);
  if (!r || !gatewayId || payment.providerName !== 'razorpay' || r.destination !== RefundDestination.ORIGINAL_PAYMENT) {
    throw new RefundError('Razorpay refund not found.', 404);
  }
  const read = () => prisma.refund.findUniqueOrThrow({ where: { id: refundId }, select: { status: true, providerRef: true } });
  if (r.status === RefundStatus.COMPLETED) return { status: r.status };
  await prisma.$executeRaw`
    UPDATE "Refund" SET "providerData" = COALESCE("providerData", '{}'::jsonb) || jsonb_build_object('checkedAt', ${new Date().toISOString()}::text)
    WHERE "id" = ${refundId}`;
  const owner = await resolveRazorpayForPayment(payment);
  if (!owner) return { status: r.status };
  try {
    const items = await applyListed(payment, gatewayId, owner);
    const now = await read();
    if (now.status === RefundStatus.PENDING && !now.providerRef && items.length < 100 && Date.now() - r.createdAt.getTime() > RESUBMIT_AFTER_MS) {
      await submit(refundId, owner);
      await advanceOrder(payment.id);
    }
  } catch (e) {
    log.warn({ refundId, err: (e as Error).message }, 'razorpay refund: check failed, nothing changed');
  }
  return { status: (await read()).status };
}

// ── Entry points ────────────────────────────────────────────────────────────

const NO_KEYS = 'The Razorpay keys that took this payment cannot be used right now, so the refund was NOT sent. Check the Razorpay settings.';

export async function refundRazorpayPayment(a: {
  paymentId: string;
  amountPaise: number;
  reason: string | null;
  actorId: string | null;
}): Promise<{ refundId: string; status: RefundStatus; error?: string }> {
  const payment = await prisma.payment.findUnique({ where: { id: a.paymentId } });
  if (payment?.providerName !== 'razorpay') throw new RefundError('Razorpay payment not found.', 404);
  const owner = await resolveRazorpayForPayment(payment);
  if (!owner) throw new RefundError(NO_KEYS, 502);
  const refundId = (await reserve(a))!;
  await submit(refundId, owner);
  const r = await prisma.refund.findUniqueOrThrow({ where: { id: refundId } });
  if (r.status !== RefundStatus.FAILED) await advanceOrder(payment.id, a.actorId);
  return { refundId, status: r.status, error: field(r.providerData, 'error') ?? undefined };
}

const AUTO_REASON = {
  LATE_CAPTURE: 'Paid after the order was cancelled',
  EXTRA_CAPTURE: 'Order was already paid',
  RESTAURANT_CANCEL: 'Cancelled by the restaurant',
};

/** Send back money that must not be kept. One per payment; a crash after the row is written is finished by the sweep. */
export async function autoRefundRazorpay(paymentId: string, cause: keyof typeof AUTO_REASON, actorId: string | null = null): Promise<void> {
  const why = AUTO_REASON[cause];
  const cancelled = cause === 'RESTAURANT_CANCEL';
  const refundId = await reserve({ paymentId, amountPaise: 'ALL', reason: `${why} (automatic refund)`, actorId, cancelled });
  if (!refundId) return;
  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { order: { select: { code: true } } } });
  const owner = await resolveRazorpayForPayment(payment);
  if (owner) {
    await submit(refundId, owner);
    const { status } = await prisma.refund.findUniqueOrThrow({ where: { id: refundId }, select: { status: true } });
    if (status !== RefundStatus.FAILED) await advanceOrder(paymentId, actorId);
  }
  if (cancelled) return; // expected, so no email: a failed or stuck refund sends its own
  await alertOperators({
    ownerId: owner?.ownerId ?? payment.credentialOwnerId,
    kind: 'refund.auto',
    entityId: refundId,
    subject: `Automatic Razorpay refund for order ${payment.order.code}`,
    body: `${why}. A full refund to the customer's original payment method was started automatically. Its result is on the Razorpay refunds screen.`,
  });
}

/**
 * A super admin sends a failed refund of a late or extra payment again, as a new attempt. Razorpay's own list is read
 * first, so money already returned (for example from the Dashboard) is recorded and never sent twice.
 */
export async function retryExtraRefund(refundId: string, actorId: string): Promise<{ refundId: string; status: RefundStatus }> {
  const r = await prisma.refund.findUnique({ where: { id: refundId }, include: { payment: true } });
  const payment = r?.payment;
  const gatewayId = payment && gatewayPaymentIdOf(payment);
  if (!r || !gatewayId || payment.providerName !== 'razorpay' || r.destination !== RefundDestination.ORIGINAL_PAYMENT) {
    throw new RefundError('Razorpay refund not found.', 404);
  }
  if (r.status !== RefundStatus.FAILED || !payment.extraCapturedAt) {
    throw new RefundError('Only a failed refund of a late or extra payment can be sent again here.', 409);
  }
  const owner = await resolveRazorpayForPayment(payment);
  if (!owner) throw new RefundError(NO_KEYS, 502);
  let listed: Entity[];
  try {
    listed = await applyListed(payment, gatewayId, owner);
  } catch (e) {
    log.warn({ refundId, err: (e as Error).message }, 'razorpay refund: retry refused, earlier refunds unknown');
    throw new RefundError('Razorpay did not answer, so nothing was sent. Try again in a few minutes.', 502);
  }
  // A refund we hold as FAILED may still be open at Razorpay.
  if (listed.length >= 100 || listed.some((e) => e.status === 'pending')) {
    throw new RefundError('Razorpay is still working on a refund of this payment. Wait for it to finish.', 409);
  }
  const id = await reserve({ paymentId: payment.id, amountPaise: 'ALL', reason: r.reason, actorId, retry: true });
  if (!id) throw new RefundError('Nothing was sent: this money is already back with the customer, or a refund is already on its way.', 409);
  await submit(id, owner);
  await advanceOrder(payment.id, actorId);
  const { status } = await prisma.refund.findUniqueOrThrow({ where: { id }, select: { status: true } });
  return { refundId: id, status };
}

/** Finish refunds whose outcome is still open. Unanswered ones every 2 minutes, accepted ones every 30. */
export async function sweepRazorpayRefunds(opts: { deadline: number }): Promise<{ checked: number }> {
  const due = await prisma.$queryRaw<{ id: string }[]>`
    SELECT r."id" FROM "Refund" r JOIN "Payment" p ON p."id" = r."paymentId"
    WHERE r."status" = 'PENDING' AND r."destination" = 'ORIGINAL_PAYMENT' AND p."providerName" = 'razorpay'
      AND COALESCE((r."providerData"->>'checkedAt')::timestamptz, r."createdAt" AT TIME ZONE 'UTC')
          < now() - CASE WHEN r."providerRef" IS NULL THEN interval '2 minutes' ELSE interval '30 minutes' END
    ORDER BY COALESCE((r."providerData"->>'checkedAt')::timestamptz, r."createdAt" AT TIME ZONE 'UTC') LIMIT 100`;
  let checked = 0;
  for (const { id } of due) {
    if (Date.now() >= opts.deadline) return { checked };
    try {
      await recheckRazorpayRefund(id);
      const r = await prisma.refund.findUniqueOrThrow({ where: { id }, include: { payment: true, order: { select: { code: true } } } });
      if (r.status === RefundStatus.PENDING && !r.providerRef && Date.now() - r.createdAt.getTime() > STUCK_AFTER_MS) {
        await alertOperators({
          ownerId: r.payment?.credentialOwnerId ?? null,
          kind: 'refund.stuck',
          entityId: id,
          windowMin: 24 * 60,
          subject: `Razorpay has not confirmed a refund for order ${r.order.code}`,
          body: 'The refund was requested over an hour ago and Razorpay has not acknowledged it. It is retried safely every few minutes. Check that the Razorpay keys still work.',
        });
      }
    } catch (e) {
      log.error({ refundId: id, err: (e as Error).message }, 'razorpay refund sweep: row failed');
    }
    checked++;
  }

  // Heal: a refund completed, but the payment or the order was not moved on (crash, or capture recorded later).
  const lagging = await prisma.refund.findMany({
    where: {
      status: RefundStatus.COMPLETED,
      destination: RefundDestination.ORIGINAL_PAYMENT,
      createdAt: { gt: new Date(Date.now() - 7 * 86_400_000) },
      payment: { is: { providerName: 'razorpay' } },
      OR: [
        { payment: { is: { status: PaymentStatus.CAPTURED } } },
        { payment: { is: { status: PaymentStatus.REFUNDED } }, order: { status: { in: [OrderStatus.REFUND_PENDING, OrderStatus.REFUND_INITIATED, OrderStatus.DELIVERED] } } },
      ],
    },
    distinct: ['paymentId'],
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  for (const r of lagging) {
    if (Date.now() >= opts.deadline) break;
    await prisma.$transaction(async (tx) => {
      await lockOrder(tx, r.orderId);
      await settlePayment(tx, r.paymentId!);
    });
    await advanceOrder(r.paymentId!);
  }
  return { checked };
}
