/**
 * Razorpay per-minute job. Everything a lost webhook, a closed tab or a crash can leave behind is
 * finished here: stored events, open payments, captures not acted on, and refunds without an answer.
 */
import { refundAfterRestaurantCancel } from '../cancel-refund';
import { prisma } from '../db';
import { log } from '../log';
import { runEvents } from '../payments/razorpay-inbox';
import { CLOSED_STATUSES, reconcileRazorpayPayment, settleRazorpayPayment } from '../payments/razorpay-reconcile';
import { closeUnneededLink } from '../payments/razorpay-link';
import { sweepRazorpayRefunds } from '../razorpay/refunds';
import { acquireJobLease, releaseJobLease } from './lease';

const LEASE = 'razorpay-sweep';
const LEASE_TTL_MS = 3 * 60_000; // the budget plus one slow gateway call, with room
const BUDGET_MS = 40_000; // the cron's curl gives up at 55 s

/** Open payments due for a check, longest unchecked first. A bank can still approve one days later. */
async function duePayments(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Payment"
    WHERE "providerName" = 'razorpay' AND "status" IN ('PENDING', 'AUTHORIZED', 'FAILED') AND "extraCapturedAt" IS NULL
      AND ("gatewayLinkId" IS NOT NULL OR "providerData"->>'link' = 'true' OR "providerRef" LIKE 'order\\_%')
      AND "createdAt" > timezone('utc', now()) - interval '7 days'
      AND "updatedAt" < timezone('utc', now()) - CASE
        WHEN "createdAt" > timezone('utc', now()) - interval '1 hour' THEN interval '50 seconds'
        WHEN "createdAt" > timezone('utc', now()) - interval '1 day' THEN interval '10 minutes'
        ELSE interval '1 hour' END
    ORDER BY "updatedAt" LIMIT 200`;
  return rows.map((r) => r.id);
}

/** Captures whose consequence is missing: order not released, cash record open, or money not sent back. */
async function unsettledCaptures(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p."id" FROM "Payment" p JOIN "Order" o ON o."id" = p."orderId"
    WHERE p."providerName" = 'razorpay' AND p."gatewayPaymentId" IS NOT NULL AND p."createdAt" > timezone('utc', now()) - interval '30 days'
      AND (
        (p."extraCapturedAt" IS NOT NULL AND p."status" <> 'REFUNDED'
          -- A failed automatic refund waits for a person; any other failed refund does not stop the automatic one.
          AND NOT EXISTS (SELECT 1 FROM "Refund" r WHERE r."paymentId" = p."id" AND (r."status" <> 'FAILED' OR r."id" LIKE 'rzauto\\_%')))
        OR (p."status" = 'CAPTURED' AND p."extraCapturedAt" IS NULL AND (
          o."status" IN ('PAYMENT_PENDING', 'PAYMENT_FAILED')
          OR EXISTS (SELECT 1 FROM "CodCollection" c WHERE c."orderId" = o."id" AND c."status" = 'PENDING_COLLECTION')
          OR (o."status"::text LIKE 'CANCELLED%' AND o."paymentMethod" <> 'COD'
              AND NOT EXISTS (SELECT 1 FROM "OrderStatusEvent" e WHERE e."orderId" = o."id" AND e."status" = 'RECEIVED')
              AND NOT EXISTS (SELECT 1 FROM "Refund" r WHERE r."paymentId" = p."id" AND r."status" <> 'FAILED')))))
    ORDER BY p."createdAt" LIMIT 100`;
  return rows.map((r) => r.id);
}

/** Paid orders a restaurant or Flavrly support cancelled where a crash came before the refund. After a day they stay with the review queue. */
async function unrefundedCancels(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT o."id" FROM "Order" o
    WHERE o."status" IN ('CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN', 'REFUND_PENDING')
      AND o."cancelledAt" BETWEEN timezone('utc', now()) - interval '1 day' AND timezone('utc', now()) - interval '1 minute'
      AND EXISTS (SELECT 1 FROM "OrderStatusEvent" e WHERE e."orderId" = o."id" AND e."status" IN ('CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN'))
      AND EXISTS (SELECT 1 FROM "Payment" p WHERE p."orderId" = o."id" AND p."providerName" = 'razorpay' AND p."status" = 'CAPTURED'
                    AND p."extraCapturedAt" IS NULL AND p."gatewayPaymentId" IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM "Refund" r WHERE r."orderId" = o."id")
    ORDER BY o."cancelledAt" LIMIT 100`;
  return rows.map((r) => r.id);
}

export async function runRazorpaySweep(opts: { budgetMs?: number } = {}): Promise<Record<string, unknown>> {
  const lease = await acquireJobLease(LEASE, LEASE_TTL_MS);
  if (!lease) return { skipped: 'already running' };
  const start = Date.now();
  const deadline = start + (opts.budgetMs ?? BUDGET_MS);
  const out: Record<string, unknown> = {};
  /** One failing step must not stop the others; each may use the time up to its share of the budget. */
  const step = async (name: string, share: number, run: (until: number) => Promise<unknown>) => {
    try {
      out[name] = await run(Math.min(deadline, start + (deadline - start) * share));
    } catch (e) {
      out[name] = 'failed';
      out.failedSteps = [...((out.failedSteps as string[]) ?? []), name];
      log.error({ step: name, err: (e as Error).message }, 'razorpay sweep: step failed');
    }
  };
  try {
    await step('events', 0.3, (until) => runEvents({ deadline: until }));
    await step('payments', 0.7, async (until) => {
      const counts: Record<string, number> = {};
      for (const id of await duePayments()) {
        if (Date.now() >= until) break;
        try {
          const { state } = await reconcileRazorpayPayment(id, 'sweep');
          counts[state] = (counts[state] ?? 0) + 1;
          if (state === 'UNPAID') {
            await closeUnneededLink(id);
            await prisma.payment.updateMany({
              where: { id, status: 'PENDING', gatewayLinkId: null, order: { status: { in: CLOSED_STATUSES } } },
              data: { status: 'FAILED', errorMessage: 'Not paid before the order was closed.' },
            });
          }
        } catch (e) {
          counts.failed = (counts.failed ?? 0) + 1;
          log.error({ paymentId: id, err: (e as Error).message }, 'razorpay sweep: payment failed');
        }
      }
      return counts;
    });
    await step('healed', 0.85, async (until) => {
      let n = 0;
      for (const id of await unsettledCaptures()) {
        if (Date.now() >= until) break;
        await settleRazorpayPayment(id);
        n++;
      }
      for (const id of await unrefundedCancels()) {
        if (Date.now() >= until) break;
        await refundAfterRestaurantCancel(id);
        n++;
      }
      return n;
    });
    await step('refunds', 1, (until) => sweepRazorpayRefunds({ deadline: until }));
  } finally {
    await releaseJobLease(LEASE, lease);
  }
  return out;
}
