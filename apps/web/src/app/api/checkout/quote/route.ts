import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { auth } from '@/server/auth';
import { quoteCart } from '@/server/checkout-quote';
import { rateLimit } from '@/server/http/rate-limit';
import { parseOrJsonError } from '@/server/zod-helpers';
import { MAX_PER_DISH } from '@/lib/checkout-helpers';

const Body = z.object({
  branchId: z.string(),
  addressId: z.string().optional(),
  fulfillmentType: z.enum(['DELIVERY', 'PICKUP', 'DINE_IN']).optional(),
  items: z.array(z.object({ menuItemId: z.string().optional(), comboId: z.string().optional(), quantity: z.number().int().positive().max(MAX_PER_DISH),
    selectedVariantId: z.string().optional().nullable(),
    selectedModifierOptionIds: z.array(z.string()).max(50).optional()
  })).max(100),
  scheduledFor: z.string().datetime().nullish(),
  couponCode: z.string().max(64).optional(),
  autoCoupon: z.boolean().optional(),
  listOffers: z.boolean().optional(),
  walletApply: z.number().nonnegative().optional(),
  loyaltyApply: z.number().nonnegative().optional()
});

export async function POST(req: NextRequest) {
  const session = await auth();
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  // P2-15: an address is quoted only for its signed-in owner (same rule as placeOrder) — never read
  // another customer's address (and its coordinates) by id.
  const { addressId, ...body } = parsed;
  const customerId = session?.user?.id ?? null;
  const address = addressId && customerId ? await prisma.address.findFirst({ where: { id: addressId, userId: customerId } }) : null;
  if (body.couponCode) {
    // Stops guessing codes. Wide enough for a cart that asks again on every change.
    const rl = await rateLimit(req, { name: 'quote-coupon', limit: 60, windowMs: 60_000, ...(customerId ? { key: customerId, ignoreIp: true } : {}) });
    if (!rl.ok) return rl.response;
  }
  const quote = await quoteCart({ ...body, customerId, address });
  return 'error' in quote ? Response.json(quote, { status: 400 }) : Response.json({ ...quote, signedIn: !!customerId });
}
