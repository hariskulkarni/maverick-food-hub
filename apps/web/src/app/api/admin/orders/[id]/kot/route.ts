import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { renderKotHtml } from '@/lib/kot-ticket';
import { staffCustomerName } from '@/lib/phone-order';
import { ticketQuery } from '@/lib/printers';
import { kitchenSettingsOf } from '@/lib/kitchen-settings';
import { moneyNeverArrived, orderPaymentState } from '@/lib/checkout-helpers';
import { STAFF_USER_SELECT } from '@/server/staff-orders';
import { requireOwnedOrder, orderScopeWhere } from '../../_helpers';

const PAYMENT_WORDS: Record<ReturnType<typeof orderPaymentState>, string> = {
  PAID: 'Paid online',
  WALLET: 'Nothing to pay',
  CASH: 'Pays by cash',
  REFUNDED: 'Payment refunded',
  CONFIRMING: 'Payment not confirmed',
  UNCONFIRMED: 'Payment not confirmed',
  UNPAID: 'Payment not confirmed',
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // C12: role gate + tenant ownership (scoped find, fail closed).
  const scope = await requireOwnedOrder(id);
  if ('error' in scope) return scope.error;
  const o = await prisma.order.findFirst({
    where: orderScopeWhere(id, scope.scopeRestaurantId),
    include: {
      items: {
        include: {
          combo: { include: { items: { include: { menuItem: { select: { name: true } } } } } },
          menuItem: { select: { category: { select: { name: true, sortOrder: true } } } },
        },
      },
      customer: { select: STAFF_USER_SELECT },
      phoneOrder: { select: { callerName: true } },
      payments: { select: { status: true, method: true } },
      branch: { select: { name: true, restaurant: { select: { name: true, storefrontConfig: true } } } },
      reservation: { select: { table: { select: { name: true } } } },
    },
  });
  if (!o) return Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 });
  // An unpaid prepaid order must not reach the kitchen, including via a printed ticket.
  if (moneyNeverArrived(o)) {
    return Response.json({ error: 'Order is awaiting payment.', reason: 'awaiting_payment' }, { status: 409 });
  }
  const { print, ...forPrinter } = ticketQuery(req.nextUrl.searchParams);
  const html = renderKotHtml({
    code: o.code,
    status: o.status,
    placedAt: o.placedAt,
    restaurantName: o.branch.restaurant.name,
    branchName: o.branch.name,
    fulfillmentType: o.fulfillmentType,
    tableName: o.reservation?.table?.name,
    scheduledFor: o.scheduledFor,
    source: o.source,
    customerName: staffCustomerName(o),
    customerPhone: o.customer?.phone,
    payment: PAYMENT_WORDS[orderPaymentState(o)],
    customerNotes: o.customerNotes,
    items: o.items.map((i) => ({
      ...i,
      parts: i.combo?.items.map((ci) => ({ name: ci.menuItem?.name ?? 'Item', quantity: ci.quantity })),
      category: i.menuItem?.category,
    })),
  }, { ...kitchenSettingsOf(o.branch.restaurant.storefrontConfig).ticket, ...forPrinter }, { print });
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
