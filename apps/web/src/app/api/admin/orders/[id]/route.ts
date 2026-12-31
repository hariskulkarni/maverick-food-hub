import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { ADMIN_BOARD_INCLUDE, KITCHEN_BOARD_INCLUDE, forStaff, withComboBreakdown } from '@/server/staff-orders';
import { withPrepSuggestion } from '@/server/dispatch/prep';
import { requireOwnedOrder, orderScopeWhere } from '../_helpers';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // C12: this returned customer PII, full address + coordinates and the rider
  // record for ANY order id, any tenant. Scope the query to the caller's
  // restaurant (super-admin unrestricted) so it fails closed.
  const scope = await requireOwnedOrder(id);
  if ('error' in scope) return scope.error;
  const where = orderScopeWhere(id, scope.scopeRestaurantId);
  if (scope.role === 'KITCHEN') {
    // The admin board hears about orders of the whole group; one where the user only cooks does not belong on it.
    if (new URL(req.url).searchParams.get('board') === 'admin') {
      return Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 });
    }
    // Same shape as the kitchen board: no address, no rider identity.
    const k = await prisma.order.findFirst({ where, include: KITCHEN_BOARD_INCLUDE });
    return k ? Response.json((await withPrepSuggestion([withComboBreakdown(k)]))[0]) : Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 });
  }
  const o = await prisma.order.findFirst({
    where,
    include: ADMIN_BOARD_INCLUDE // P2-13: customer/rider as {id,name,phone}, never full User rows
  });
  if (!o) return Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 });
  return Response.json((await withPrepSuggestion([forStaff(o)]))[0]);
}
