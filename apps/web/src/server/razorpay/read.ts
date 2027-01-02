/**
 * Read side of the Razorpay screens. Every query takes the restaurant to bind to: the admin routes always pass
 * theirs, only the platform routes may pass null (everything). Raw gateway payloads are never selected.
 */
import { RESTAURANT_HAS_CASH } from '@/lib/checkout-helpers';
import { OrderStatus, PaymentStatus, Prisma, RefundDestination, RefundStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { decimalToPaise } from '../pg/money';
import type { RzpAttention, RzpDisputeRow, RzpPage, RzpPaymentFilter, RzpPaymentRow, RzpRefundFilter, RzpRefundRow, RzpSettlementRow } from '@/lib/razorpay-types';
import { TEST_OWNER } from '../payments/razorpay-creds';
import { CLOSED_STATUSES, NOT_ACCEPTED } from '../payments/razorpay-reconcile';
import { gatewayPaymentIdOf } from './shared';

const PAGE = 25;
const Cursor = z.string().min(1).max(64).optional();

const ofOrder = (restaurantId: string | null): Prisma.OrderWhereInput => (restaurantId ? { branch: { restaurantId } } : {});
const orderSelect = { code: true, branch: { select: { restaurant: { select: { name: true } } } } } as const;
const newestFirst = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
const after = (cursor?: string) => ({ take: PAGE + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });

function page<R extends { id: string }, T>(rows: R[], map: (r: R) => T): RzpPage<T> {
  const shown = rows.slice(0, PAGE);
  return { rows: shown.map(map), nextCursor: rows.length > PAGE ? shown[PAGE - 1]!.id : null };
}

const text = (data: Prisma.JsonValue, key: string): string | null => {
  const v = data && typeof data === 'object' && !Array.isArray(data) ? data[key] : null;
  return typeof v === 'string' ? v : null;
};

/** What the attention cards count and what "Show them" lists: one clause each, so the two cannot differ. Test orders need nobody: the plain lists show them by their TEST- code. */
const PAYMENT_FILTERS: Record<RzpPaymentFilter, Prisma.PaymentWhereInput> = {
  EXTRA: { extraCapturedAt: { not: null }, status: { not: PaymentStatus.REFUNDED } },
  WRONG_AMOUNT: { errorMessage: { startsWith: NOT_ACCEPTED } },
  // Until one payment goes back: a refund on the order, or the cash record waived after the cash was returned by hand.
  CASH_TOO: {
    status: PaymentStatus.CAPTURED,
    extraCapturedAt: null,
    order: { codCollection: { is: { amountCollected: { gt: 0 }, OR: [{ status: { not: 'WAIVED' } }, { notes: { contains: RESTAURANT_HAS_CASH } }] } }, refunds: { none: { status: { not: RefundStatus.FAILED } } } },
  },
};
/** Failed refunds nobody has sent again. Same rule as `sentAgain`: a newer attempt on the payment for at least as much replaces it. */
const owedRefunds = async (restaurantId: string | null): Promise<Prisma.RefundWhereInput> => {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT f."id" FROM "Refund" f
    JOIN "Payment" p ON p."id" = f."paymentId"
    JOIN "Order" o ON o."id" = f."orderId"
    JOIN "Branch" b ON b."id" = o."branchId"
    WHERE f."status" = 'FAILED' AND p."providerName" = 'razorpay' AND p."status" <> 'REFUNDED' AND NOT o."isTest"
      ${restaurantId ? Prisma.sql`AND b."restaurantId" = ${restaurantId}` : Prisma.empty}
      AND NOT EXISTS (
        SELECT 1 FROM "Refund" n WHERE n."paymentId" = f."paymentId" AND n."createdAt" > f."createdAt" AND n."amount" >= f."amount")`;
  return { id: { in: rows.map((r) => r.id) } };
};
/** Razorpay never says that a customer gave up, so the order tells: once it failed or closed, nobody is paying. */
const GIVEN_UP: OrderStatus[] = [OrderStatus.PAYMENT_FAILED, ...CLOSED_STATUSES];
const PaymentFilter = z.enum(['EXTRA', 'WRONG_AMOUNT', 'CASH_TOO']);
const RefundFilter = z.enum(['OWED']);

const paymentWhere = (restaurantId: string | null, status?: PaymentStatus | RzpPaymentFilter): Prisma.PaymentWhereInput => {
  const filter = PaymentFilter.safeParse(status);
  const scope = { providerName: 'razorpay', order: ofOrder(restaurantId) };
  if (filter.success) return { AND: [scope, { order: { isTest: false } }, PAYMENT_FILTERS[filter.data]] };
  if (status === PaymentStatus.PENDING) return { ...scope, status, NOT: { order: { status: { in: GIVEN_UP } } } };
  if (status === PaymentStatus.FAILED) return { ...scope, OR: [{ status }, { status: PaymentStatus.PENDING, order: { status: { in: GIVEN_UP } } }] };
  return { ...scope, status: status as PaymentStatus | undefined };
};
const refundWhere = async (restaurantId: string | null, status?: RefundStatus | RzpRefundFilter): Promise<Prisma.RefundWhereInput> => {
  const filter = RefundFilter.safeParse(status);
  return { ...razorpayRefund, ...(filter.success ? await owedRefunds(restaurantId) : { status: status as RefundStatus | undefined }), order: ofOrder(restaurantId) };
};

async function payments(restaurantId: string | null, status?: PaymentStatus | RzpPaymentFilter, cursor?: string): Promise<RzpPage<RzpPaymentRow>> {
  const rows = await prisma.payment.findMany({
    where: paymentWhere(restaurantId, status),
    orderBy: newestFirst,
    ...after(cursor),
    select: {
      id: true, orderId: true, status: true, amount: true, gatewayFeePaise: true, gatewayPaymentId: true, providerRef: true,
      settlementUtr: true, extraCapturedAt: true, errorMessage: true, createdAt: true,
      order: { select: { ...orderSelect, status: true } },
      refunds: { where: { status: RefundStatus.COMPLETED, destination: RefundDestination.ORIGINAL_PAYMENT }, select: { amount: true } },
    },
  });
  return page(rows, (p) => ({
    id: p.id,
    orderId: p.orderId,
    orderCode: p.order.code,
    restaurantName: p.order.branch.restaurant.name,
    status: p.status === PaymentStatus.PENDING && GIVEN_UP.includes(p.order.status) ? PaymentStatus.FAILED : p.status,
    extra: p.extraCapturedAt !== null,
    amountPaise: decimalToPaise(p.amount),
    feePaise: p.gatewayFeePaise,
    refundedPaise: p.refunds.reduce((n, r) => n + decimalToPaise(r.amount), 0),
    gatewayPaymentId: gatewayPaymentIdOf(p),
    settlementUtr: p.settlementUtr,
    error: p.errorMessage,
    createdAt: p.createdAt.toISOString(),
  }));
}

const razorpayRefund: Prisma.RefundWhereInput = {
  destination: RefundDestination.ORIGINAL_PAYMENT,
  payment: { is: { providerName: 'razorpay' } },
};

async function refunds(restaurantId: string | null, status?: RefundStatus | RzpRefundFilter, cursor?: string): Promise<RzpPage<RzpRefundRow>> {
  const rows = await prisma.refund.findMany({
    where: await refundWhere(restaurantId, status),
    orderBy: newestFirst,
    ...after(cursor),
    include: {
      order: { select: orderSelect },
      payment: { select: { status: true, extraCapturedAt: true, refunds: { where: { status: RefundStatus.PENDING, destination: RefundDestination.ORIGINAL_PAYMENT }, select: { id: true } } } },
    },
  });
  return page(rows, (r) => ({
    id: r.id,
    orderId: r.orderId,
    orderCode: r.order.code,
    restaurantName: r.order.branch.restaurant.name,
    status: r.status,
    amountPaise: decimalToPaise(r.amount),
    gatewayRefundId: r.providerRef,
    arn: text(r.providerData, 'arn'),
    error: text(r.providerData, 'error'),
    canRetry: r.status === RefundStatus.FAILED && !!r.payment?.extraCapturedAt && r.payment.status !== PaymentStatus.REFUNDED && !r.payment.refunds.length,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** A restaurant sees disputes on its own orders and every dispute on its own Razorpay account. Disputes of test keys cost nothing. */
const disputeScope = (restaurantId: string | null) => Prisma.sql`NOT starts_with(d."credentialOwnerId", ${TEST_OWNER})
  ${restaurantId ? Prisma.sql`AND (d."credentialOwnerId" = ${restaurantId} OR b."restaurantId" = ${restaurantId})` : Prisma.empty}`;
const disputeFrom = Prisma.sql`
  FROM "RazorpayDispute" d
  LEFT JOIN "Order" o ON o."id" = d."orderId"
  LEFT JOIN "Branch" b ON b."id" = o."branchId"
  LEFT JOIN "Restaurant" r ON r."id" = COALESCE(b."restaurantId", d."credentialOwnerId")`;

/**
 * Open disputes first, nearest deadline first (no deadline last), then the rest newest first.
 * The cursor carries the position itself, so paging survives a dispute changing status in between.
 */
const disputeOrder = Prisma.sql`
  (CASE WHEN d."status" = 'open' THEN 0 ELSE 1 END),
  (CASE WHEN d."status" = 'open' THEN COALESCE(round(extract(epoch FROM d."respondBy") * 1000), 9e15)
        ELSE -round(extract(epoch FROM d."createdAt") * 1000) END)::float8`;
const DisputeCursor = z.string().regex(/^[01]\.-?\d{1,16}\.\w{1,40}$/);

async function disputes(restaurantId: string | null, status?: string, cursor?: string): Promise<RzpPage<RzpDisputeRow>> {
  const [group, key, id] = cursor ? cursor.split('.') : [];
  const rows = await prisma.$queryRaw<
    { id: string; orderId: string | null; code: string | null; name: string | null; amountPaise: number; phase: string; status: string; reasonCode: string | null; respondBy: Date | null; position: string }[]
  >`
    SELECT concat_ws('.', ${disputeOrder}::numeric::bigint, d."id") AS "position", d."id", d."orderId", o."code", r."name", d."amountPaise", d."phase", d."status", d."reasonCode", d."respondBy"
    ${disputeFrom}
    WHERE ${disputeScope(restaurantId)}
      ${status ? Prisma.sql`AND d."status" = ${status}` : Prisma.empty}
      ${cursor ? Prisma.sql`AND (${disputeOrder}, d."id") > (${Number(group)}::int, ${Number(key)}::float8, ${id})` : Prisma.empty}
    ORDER BY ${disputeOrder}, d."id" LIMIT ${PAGE + 1}`;
  const { rows: shown, nextCursor } = page(rows, (d) => ({
    id: d.id,
    orderId: d.orderId,
    orderCode: d.code,
    restaurantName: d.name ?? 'Flavrly account',
    amountPaise: d.amountPaise,
    phase: d.phase,
    status: d.status,
    reasonCode: d.reasonCode,
    respondBy: d.respondBy?.toISOString() ?? null,
  }));
  return { rows: shown, nextCursor: nextCursor && rows[PAGE - 1]!.position };
}

/** Settlements belong to a Razorpay account, so an outlet using its parent's keys sees none. */
async function settlements(restaurantId: string | null, status?: string, cursor?: string): Promise<RzpPage<RzpSettlementRow>> {
  const rows = await prisma.razorpaySettlement.findMany({
    where: { status, ...(restaurantId ? { credentialOwnerId: restaurantId } : {}) },
    orderBy: [{ gatewayCreatedAt: 'desc' }, { id: 'desc' }],
    ...after(cursor),
  });
  const names = await prisma.restaurant.findMany({
    where: { id: { in: [...new Set(rows.map((s) => s.credentialOwnerId))] } },
    select: { id: true, name: true },
  });
  return page(rows, (s) => ({
    id: s.id,
    restaurantName: names.find((n) => n.id === s.credentialOwnerId)?.name ?? 'Flavrly account',
    amountPaise: s.amountPaise,
    feesPaise: s.feesPaise,
    taxPaise: s.taxPaise,
    status: s.status,
    utr: s.utr,
    createdAt: s.gatewayCreatedAt.toISOString(),
  }));
}

const LISTS = {
  payments: [z.union([z.nativeEnum(PaymentStatus), PaymentFilter]), payments],
  refunds: [z.union([z.nativeEnum(RefundStatus), RefundFilter]), refunds],
  disputes: [z.enum(['open', 'under_review', 'won', 'lost', 'closed']), disputes],
  settlements: [z.enum(['created', 'processed', 'failed']), settlements],
} as const;

/** GET /razorpay/{payments,refunds,disputes,settlements} for both screens. */
export async function razorpayListResponse(list: string, restaurantId: string | null, params: URLSearchParams): Promise<Response> {
  if (!Object.hasOwn(LISTS, list)) return Response.json({ error: 'Not found' }, { status: 404 });
  const [Status, read] = LISTS[list as keyof typeof LISTS];
  const status = Status.optional().safeParse(params.get('status') || undefined);
  const cursor = (list === 'disputes' ? DisputeCursor.optional() : Cursor).safeParse(params.get('cursor') || undefined);
  if (!status.success || !cursor.success) return Response.json({ error: 'Invalid status or cursor.' }, { status: 400 });
  return Response.json(await read(restaurantId, status.data as never, cursor.data));
}

export async function razorpayAttention(restaurantId: string | null): Promise<RzpAttention> {
  const [open, failedRefunds, extraCaptures, amountMismatches, paidCashToo, deadLetteredEvents] = await Promise.all([
    prisma.$queryRaw<{ n: number; next: Date | null }[]>`
      SELECT count(*)::int AS n, min(d."respondBy") FILTER (WHERE d."respondBy" > (now() AT TIME ZONE 'UTC')) AS next
      ${disputeFrom} WHERE d."status" = 'open' AND ${disputeScope(restaurantId)}`,
    refundWhere(restaurantId, 'OWED').then((where) => prisma.refund.count({ where })),
    prisma.payment.count({ where: paymentWhere(restaurantId, 'EXTRA') }),
    prisma.payment.count({ where: paymentWhere(restaurantId, 'WRONG_AMOUNT') }),
    prisma.payment.count({ where: paymentWhere(restaurantId, 'CASH_TOO') }),
    prisma.paymentWebhookEvent.count({
      where: { provider: 'razorpay', processed: false, deadLetteredAt: { not: null }, ...(restaurantId ? { restaurantId } : { OR: [{ restaurantId: null }, { restaurantId: { not: { startsWith: TEST_OWNER } } }] }) },
    }),
  ]);
  return {
    openDisputes: open[0]!.n,
    nextDisputeDeadline: open[0]!.next?.toISOString() ?? null,
    failedRefunds,
    extraCaptures,
    amountMismatches,
    paidCashToo,
    deadLetteredEvents,
  };
}
