import { notFound, redirect } from 'next/navigation';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { findFeedbackByOrder, FEEDBACK_WINDOW_MS } from '@/server/feedback';
import { resolveGoogleReviewUrl } from '@/server/reviews/acquisition';
import { OrderTrackerClient } from './tracker-client';
import { moneyBack, refundBankRef, sentAgain } from '@/lib/checkout-helpers';
import { WALLET_RESTORE_NOTE } from '@/server/order-benefits';
import { CUSTOMER_ORDER_INCLUDE, withoutUnpaidCodes } from '@/server/customer-order-view';
import { TestOrderNote } from '@/components/test-mode';

export const metadata = { title: 'Order' };

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?next=/orders/${id}`);
  const o = await prisma.order.findUnique({
    where: { id },
    include: CUSTOMER_ORDER_INCLUDE
  });
  if (!o || o.customerId !== session.user.id) return notFound();

  // Hydrate the feedback summary so the tracker can render the right CTA
  // (give / edit / read-only) without an extra client-side fetch.
  // Which staff member moderated or replied, and why it was flagged, stays on the server.
  const { moderatedByUserId, moderatedAt, flagReason, replyByUserId, ...feedback } = ((await findFeedbackByOrder(id)) ?? {}) as any;
  const delivered: Date | null =
    (o.assignment as any)?.deliveredAt ?? (o as any).deliveredAt ?? (o.status === 'DELIVERED' ? o.updatedAt : null);
  // A test order is not rated, so its window is already over.
  const windowEndsAt = o.isTest ? new Date(0) : delivered ? new Date(delivered.getTime() + FEEDBACK_WINDOW_MS) : null;
  // Google review link + tracked token (if a review ask exists) for the
  // post-delivery "Review us on Google" block — shown the same at every rating.
  // Resolved up front so the block appears when the live tracker flips to DELIVERED.
  // The customer view's branch select is explicit (no restaurantId), so look it up server-side.
  const [google, reviewRequest, refunds, payments, walletBack, pointsBack] = await Promise.all([
    (async (): Promise<{ url: string | null }> => {
      const b = await prisma.branch.findUnique({ where: { id: o.branch.id }, select: { restaurantId: true } });
      return b ? resolveGoogleReviewUrl(b.restaurantId) : { url: null };
    })().catch(() => ({ url: null })),
    prisma.reviewRequest.findUnique({ where: { orderId: id }, select: { token: true } }).catch(() => null),
    prisma.refund.findMany({
      where: { orderId: id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, amount: true, destination: true, status: true, createdAt: true, providerData: true, paymentId: true }
    }),
    prisma.payment.findMany({ where: { orderId: id }, select: { id: true, status: true, extraCapturedAt: true } }),
    prisma.walletTransaction.findFirst({ where: { orderId: id, type: 'REFUND', note: { startsWith: WALLET_RESTORE_NOTE } }, select: { amount: true } }),
    prisma.loyaltyTransaction.findFirst({ where: { orderId: id, type: 'ADJUSTMENT', points: { gt: 0 } }, select: { points: true } })
  ]);

  return (
    <>
      {o.isTest && <div className="container max-w-4xl pt-4"><TestOrderNote /></div>}
      <OrderTrackerClient
        order={JSON.parse(JSON.stringify(withoutUnpaidCodes(o)))}
        // providerData stays on the server; only the bank reference goes to the browser.
        refunds={refunds.filter((r) => !sentAgain(r, refunds)).map((r) => ({
          id: r.id,
          amount: Number(r.amount),
          destination: r.destination,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
          bankRef: refundBankRef(r.providerData)
        }))}
        noRefund={moneyBack(payments, refunds) === 'NOT_REFUNDED'}
        returned={{ wallet: Number(walletBack?.amount ?? 0), points: pointsBack?.points ?? 0 }}
        existingFeedback={feedback.id ? JSON.parse(JSON.stringify(feedback)) : null}
        deliveredAt={delivered ? delivered.toISOString() : null}
        feedbackWindowEndsAt={windowEndsAt ? windowEndsAt.toISOString() : null}
        googleReviewUrl={o.isTest ? null : google.url}
        reviewToken={reviewRequest?.token ?? null}
      />
    </>
  );
}
