/**
 * Where a customer waits while an online payment is confirmed.
 *
 * They arrive from the Razorpay window or its callback route, from
 * `/api/payments/phonepe/return` (which has already reconciled once), or from
 * Flavrly PG. A UPI payment can stay unconfirmed for a minute or two after the
 * browser returns, so the view polls our status endpoint until there is a
 * definite answer, then forwards to order tracking.
 */
import { notFound, redirect } from 'next/navigation';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { PAYABLE_ORDER_STATUSES } from '@/lib/checkout-helpers';
import { PaymentStatusView } from './payment-status-view';
import type { Rail } from './states';
import { TestOrderNote } from '@/components/test-mode';

export const metadata = { title: 'Payment status' };
export const dynamic = 'force-dynamic';

export default async function PaymentStatusPage({
  searchParams
}: {
  searchParams: Promise<{ orderId?: string; provider?: string }>;
}) {
  const { orderId, provider } = await searchParams;
  if (typeof orderId !== 'string' || !orderId) redirect('/orders');
  const session = await auth();
  if (!session?.user?.id) {
    const here = `/checkout/payment-status?orderId=${encodeURIComponent(orderId)}${provider === 'youpi' ? '&provider=youpi' : ''}`;
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      code: true,
      isTest: true,
      status: true,
      customerId: true,
      total: true,
      branch: { select: { restaurant: { select: { name: true } } } },
      // The newest attempt decides which gateway's status endpoint to ask.
      payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { providerName: true, amount: true } }
    }
  });
  if (!order || order.customerId !== session.user.id) return notFound();

  const latest = order.payments[0];
  const rail: Rail =
    provider === 'youpi' || latest?.providerName === 'youpi' ? 'youpi' : latest?.providerName === 'razorpay' ? 'razorpay' : 'phonepe';

  return (
    <div className="mx-auto max-w-md px-4 py-10 sm:py-16">
      {order.isTest && <TestOrderNote className="mb-4" />}
      <PaymentStatusView
        orderId={orderId}
        rail={rail}
        orderCode={order.code}
        amount={Number(latest?.amount ?? order.total)}
        closed={!(PAYABLE_ORDER_STATUSES as readonly string[]).includes(order.status)}
        merchantName={order.branch.restaurant.name}
      />
    </div>
  );
}
