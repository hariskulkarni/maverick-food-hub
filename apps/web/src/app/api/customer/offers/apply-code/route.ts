/**
 * POST /api/customer/offers/apply-code
 *
 * Customer enters a coupon-style code at checkout. Returns the eligibility
 * verdict — eligible codes carry an amountOff + breakdown, ineligible ones
 * carry a `reason` ("expired", "min order ₹500", "wrong channel"…).
 *
 * Body:
 *   {
 *     code: string,
 *     branchId: string,
 *     cart: [{ menuItemId, categoryId?, unitPrice, quantity }]
 *   }
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { customerOffer, loadOfferByCode, resolveCartBranch, couponCodeExistsElsewhere } from '@/server/offers';
import { parseOrJsonError } from '@/server/zod-helpers';
import { rateLimit } from '@/server/http/rate-limit';

export const dynamic = 'force-dynamic';

const CartLine = z.object({
  menuItemId: z.string().max(64),
  categoryId: z.string().max(64).nullable().optional(),
  unitPrice: z.number().min(0).max(1_000_000),
  // Same bounds as placing an order: some offers are worked out unit by unit.
  quantity: z.number().int().min(1).max(50)
});

const Body = z.object({
  code: z.string().min(1).max(64),
  branchId: z.string(),
  cart: z.array(CartLine).max(100),
  channel: z.enum(['ONLINE', 'DINE_IN']).optional()
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const role = session.user.role;
  if (role === 'ADMIN' || role === 'RIDER' || role === 'KITCHEN' || role === 'SUPER_ADMIN') {
    return new Response('Forbidden', { status: 403 });
  }

  // Per person, on any network: stops guessing codes.
  const rl = await rateLimit(req, { name: 'offer-code', limit: 20, windowMs: 60_000, key: session.user.id, ignoreIp: true });
  if (!rl.ok) return rl.response;

  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;

  // Authoritative branch derived from the cart's menu items — never trust a
  // possibly-stale client branchId (see resolveCartBranch).
  const branch = await resolveCartBranch(data.cart.map((l) => l.menuItemId), data.branchId);
  if (!branch) return new Response('Branch not found', { status: 404 });

  const subtotal = data.cart.reduce((s, l) => s + l.unitPrice * l.quantity, 0);

  const result = await loadOfferByCode(data.code, {
    cart: data.cart.map((l) => ({ ...l, categoryId: l.categoryId ?? null })),
    subtotal,
    channel: data.channel ?? 'ONLINE',
    branchId: branch.id,
    restaurantId: branch.restaurantId,
    customerId: session.user.id
  });

  if (!result || !result.evaluation) {
    // The code wasn't found for THIS cart's restaurant. If it exists for a
    // different restaurant, say so precisely instead of a flat "invalid".
    const elsewhere = await couponCodeExistsElsewhere(data.code, session.user.id);
    return Response.json({
      winner: null,
      evaluation: null,
      reason: elsewhere
        ? "This code is for a different restaurant. Add items from that restaurant to use it."
        : 'Code not found',
      error: elsewhere
        ? "This code is for a different restaurant. Add items from that restaurant to use it."
        : 'Code is invalid or not applicable',
      customerOrderCount: result?.customerOrderCount ?? 0
    });
  }

  return Response.json({
    ...result,
    winner: result.winner && { ...result.winner, offer: customerOffer(result.winner.offer) },
    evaluation: { ...result.evaluation, offer: customerOffer(result.evaluation.offer) }
  });
}
