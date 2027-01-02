/** GET: what may be refunded on an order and where the money can go, by the rules of the website's refund form. Sending it is POST /api/platform/orders/[id]. */
import { NextRequest } from 'next/server';
import { holderNote, refundPlan, type RefundableOrder } from '@/lib/refund-options';
import { requireSuperAdminApi } from '@/server/api-auth';
import { prisma } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const order = await prisma.order.findUnique({
    where: { id: (await params).id },
    select: {
      id: true, code: true, status: true, total: true, walletApplied: true, paymentMethod: true,
      branch: { select: { restaurant: { select: { name: true } } } },
      codCollection: { select: { status: true, amountCollected: true, notes: true } },
      payments: { select: { id: true, status: true, amount: true, providerName: true, credentialOwnerId: true, extraCapturedAt: true, gatewayPaymentId: true, providerRef: true } },
      refunds: { select: { amount: true, status: true, paymentId: true } }
    }
  });
  if (!order) return Response.json({ error: 'Order not found.' }, { status: 404 });
  const { remaining, suggested, alreadyRefunded, accepted, preselected, blocked, manual, holder } = refundPlan(JSON.parse(JSON.stringify(order)) as RefundableOrder);
  return Response.json({
    code: order.code, restaurantName: order.branch.restaurant.name, remaining, suggested, alreadyRefunded, preselected, blocked, manual,
    destinations: accepted.map((id) => ({ id, note: holderNote(holder, id) }))
  }, { headers: { 'Cache-Control': 'no-store' } });
}
