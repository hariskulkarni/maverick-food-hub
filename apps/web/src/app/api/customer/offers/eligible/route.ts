/**
 * POST /api/customer/offers/eligible
 *
 * Returns the full list of offers the customer could apply, with eligibility
 * verdicts (eligible offers carry an amountOff, ineligible ones carry a
 * `reason` string the UI can render as "Add ₹120 more to unlock…"). Also
 * returns `bestPick` — the optimal stackable/non-stackable winner set the
 * server would auto-apply if the customer accepts.
 *
 * Body:
 *   {
 *     branchId: string,
 *     cart: [{ menuItemId, categoryId?, unitPrice, quantity }]
 *   }
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { customerOffer, loadAndApplyOffers, resolveCartBranch } from '@/server/offers';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';

const CartLine = z.object({
  menuItemId: z.string().max(64),
  categoryId: z.string().max(64).nullable().optional(),
  unitPrice: z.number().min(0).max(1_000_000),
  // Same bounds as placing an order: some offers are worked out unit by unit.
  quantity: z.number().int().min(1).max(50)
});

const Body = z.object({
  branchId: z.string(),
  cart: z.array(CartLine).max(100),
  channel: z.enum(['ONLINE', 'DINE_IN']).optional(),
  fulfillmentType: z.enum(['DELIVERY', 'PICKUP', 'DINE_IN']).optional()
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const role = session.user.role;
  if (role === 'ADMIN' || role === 'RIDER' || role === 'KITCHEN' || role === 'SUPER_ADMIN') {
    return new Response('Forbidden', { status: 403 });
  }

  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;

  // Authoritative branch: derive it from the cart's actual menu items. A menu
  // item belongs to exactly one branch, so this can never mismatch the items
  // the way a stale/guessed client branchId can. Fall back to the passed
  // branchId only for carts with no resolvable items (e.g. combo-only).
  const branch = await resolveCartBranch(data.cart.map((l) => l.menuItemId), data.branchId);
  if (!branch) return new Response('Branch not found', { status: 404 });

  const subtotal = data.cart.reduce((s, l) => s + l.unitPrice * l.quantity, 0);

  // Backfill each line's categoryId from the DB when the client didn't send it,
  // so CATEGORY-scoped offers (incl. category-based BOGO) evaluate correctly.
  // The cart UI historically omitted categoryId — this makes it authoritative.
  const needCat = data.cart.filter((l) => !l.categoryId).map((l) => l.menuItemId);
  let catByItem = new Map<string, string | null>();
  if (needCat.length > 0) {
    const rows = await prisma.menuItem.findMany({
      where: { id: { in: needCat } },
      select: { id: true, categoryId: true }
    });
    catByItem = new Map(rows.map((r) => [r.id, r.categoryId ?? null]));
  }

  const ctx = {
    cart: data.cart.map((l) => ({ ...l, categoryId: l.categoryId ?? catByItem.get(l.menuItemId) ?? null })),
    subtotal,
    channel: data.channel ?? 'ONLINE',
    fulfillmentType: data.fulfillmentType ?? null,
    branchId: branch.id,
    restaurantId: branch.restaurantId,
    customerId: session.user.id
  };
  // The list shows every offer; the savings promised are only what checkout applies without a code.
  const [result, auto] = await Promise.all([
    loadAndApplyOffers(ctx, { autoOnly: false, includeAll: true }),
    loadAndApplyOffers(ctx, { autoOnly: true })
  ]);

  return Response.json({
    subtotal,
    evaluations: result.evaluations.map((e) => ({ ...e, offer: customerOffer(e.offer) })),
    bestPick: {
      winners: auto.winners.map((w) => ({ ...w, offer: customerOffer(w.offer) })),
      totalAmountOff: auto.totalAmountOff
    },
    customerOrderCount: result.customerOrderCount
  });
}
