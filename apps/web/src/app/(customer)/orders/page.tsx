import { redirect } from 'next/navigation';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { PAYMENT_STATE_LABEL, orderPaymentState } from '@/lib/checkout-helpers';
import { OrdersClient, type OrderRow } from './orders-client';

export const metadata = { title: 'My orders' };

export default async function OrdersPage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/login?next=/orders');

  // Pull orders + their feedback (if any) + deliveredAt so the client can
  // pick the right CTA without a per-row round-trip. The Prisma client is
  // stale on feedback, hence the `as any` include.
  const orders = await prisma.order.findMany({
    where: { customerId: session.user.id },
    include: {
      items: true,
      branch: { select: { restaurant: { select: { name: true } } } },
      payments: { select: { status: true, method: true } },
      assignment: { select: { deliveredAt: true } },
      // No staff ids or flag reason: the row goes to the browser.
      feedback: {
        select: {
          id: true, orderId: true, customerId: true, foodRating: true, deliveryRating: true, overallRating: true, comment: true,
          issueTags: true, imageUrl: true, shareCommentWithRider: true, sharePublicly: true, windowEndsAt: true, createdAt: true, editedAt: true
        }
      }
    },
    orderBy: { placedAt: 'desc' }
  });

  const rows: OrderRow[] = orders.map((o: any) => {
    const delivered: Date | null =
      o.assignment?.deliveredAt ?? o.deliveredAt ?? (o.status === 'DELIVERED' ? o.updatedAt : null);
    return {
      id: o.id,
      code: o.code,
      status: o.status,
      fulfillmentType: o.fulfillmentType,
      restaurantName: o.branch.restaurant.name,
      placedAt: (o.placedAt as Date).toISOString(),
      total: o.total.toString(),
      payment: PAYMENT_STATE_LABEL[orderPaymentState(o)],
      items: o.items.map((i: any) => ({ id: i.id, name: i.name, quantity: i.quantity })),
      deliveredAt: delivered ? new Date(delivered).toISOString() : null,
      isTest: o.isTest,
      feedback: o.feedback
        ? JSON.parse(JSON.stringify(o.feedback))
        : null
    };
  });

  return <OrdersClient orders={rows} />;
}
