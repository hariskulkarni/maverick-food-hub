import { prisma } from '@/server/db';
import { KITCHEN_BOARD_INCLUDE, KITCHEN_STATUSES, loadKitchenSettings, withComboBreakdown } from '@/server/staff-orders';
import { withPrepSuggestion } from '@/server/dispatch/prep';
import { requireRestaurant, accessibleOrderScope } from '@/server/tenancy';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Kitchen snapshot — returns every active order for the signed-in kitchen
 * user's restaurant, shaped exactly like the server-page initial load.
 *
 * Purpose: the kitchen board hits this every 15s and on tab-visible to
 * defend against SSE silently dropping (laptop sleep, nginx restart, flaky
 * mobile data tower). The SSE path is still the fast path; this is the
 * safety net that guarantees no order is invisible for more than ~15s
 * regardless of what fails between database and browser.
 *
 * Auth: scoped by `requireRestaurant()` — kitchen + admin roles already
 * pass; the resolver throws on anonymous / wrong-role.
 */
export async function GET() {
  try {
    await requireRestaurant(); // role/membership gate
  } catch (e) {
    if (e instanceof Response) return e; // a thrown Response would become a 500
    throw e;
  }
  // Span every restaurant this account manages — same scope as the SSR page.
  const scope = await accessibleOrderScope();
  if (!scope) return new Response('No restaurant for this user', { status: 404 });
  const orders = await prisma.order.findMany({
    where: {
      branchId: { in: scope.branchIds },
      status: { in: KITCHEN_STATUSES }
    },
    include: KITCHEN_BOARD_INCLUDE, // P2-13: customer as {id,name,phone}
    orderBy: [{ acceptedAt: 'asc' }, { placedAt: 'asc' }]
  });
  // Same combo expansion the SSR path does — keeps the shape identical so
  // the client can swap snapshot for SSE-driven state without juggling
  // two formats.
  const decorated = (await withPrepSuggestion(orders)).map((o) => ({
    ...withComboBreakdown(o),
    _label: scope.labelByBranchId[o.branchId] ?? null,
  }));
  return Response.json(
    {
      at: new Date().toISOString(),
      branchId: scope.primaryBranchId,
      // Sent every time, so a screen that is never reloaded still picks up a change.
      settings: await loadKitchenSettings(prisma, scope.branchIds),
      orders: JSON.parse(JSON.stringify(decorated))
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
