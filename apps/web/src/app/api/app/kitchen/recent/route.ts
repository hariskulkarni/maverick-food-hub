/** GET /api/app/kitchen/recent — the last 20 orders that left the board in the past 12 hours, newest first, shaped like the board. */
import { OrderStatus } from '@prisma/client';
import { prisma } from '@/server/db';
import { kitchenScope, noStore, requireKitchen } from '@/server/kitchen-app';
import { KITCHEN_BOARD_INCLUDE, KITCHEN_STATUSES, withComboBreakdown } from '@/server/staff-orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DAY_MS = 86_400_000;

export async function GET() {
  const session = await requireKitchen();
  if (session instanceof Response) return session;
  const scope = await kitchenScope(session.user.id);
  if (!scope) return noStore({ orders: [] });
  const now = Date.now();
  const orders = await prisma.order.findMany({
    where: {
      branchId: { in: scope.branchIds },
      placedAt: { gt: new Date(now - 14 * DAY_MS) }, // has an index; orders are scheduled up to 7 days ahead
      updatedAt: { gt: new Date(now - DAY_MS / 2) },
      status: { notIn: [...KITCHEN_STATUSES, OrderStatus.PAYMENT_PENDING, OrderStatus.PAYMENT_FAILED] },
      statusEvents: { some: { status: OrderStatus.RECEIVED } }, // it was on the board
    },
    include: KITCHEN_BOARD_INCLUDE,
    orderBy: { updatedAt: 'desc' },
    take: 20,
  });
  const label = Object.fromEntries(scope.restaurants.flatMap((r) => r.branches.map((b) => [b.id, { restaurantId: r.id, restaurantName: r.name, branchName: b.name }])));
  // Done with: the kitchen has no more reason to call the customer.
  return noStore({ orders: orders.map((o) => ({ ...withComboBreakdown({ ...o, customer: { ...o.customer, phone: null } }), _label: label[o.branchId] ?? null })) });
}
