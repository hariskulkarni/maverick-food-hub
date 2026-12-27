import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { placeOrder, PgUnavailableError, CheckoutRejectedError } from '@/server/orders';
import { BenefitUnavailableError } from '@/server/order-benefits';
import { PaymentMethod, FulfillmentType } from '@prisma/client';
import { prisma } from '@/server/db';
import { paymentProvider } from '@/server/payments';
import { isOnlineMethod } from '@/server/payments/online';
import { log } from '@/server/log';
import { parseOrJsonError } from '@/server/zod-helpers';
import { phoneGateResponse } from '@/server/customer-phone';

const Body = z.object({
  branchId: z.string(),
  addressId: z.string().optional(),
  items: z.array(z.object({
    menuItemId: z.string().optional(),
    comboId: z.string().optional(),
    // P2-16: bounded so a huge quantity / note is a 400, not a Decimal overflow 500.
    quantity: z.number().int().positive().max(50),
    notes: z.string().max(300).optional(),
    // Variant (size) + modifier (add-on) selections. Server re-prices from
    // these — client-sent prices are never trusted.
    selectedVariantId: z.string().optional().nullable(),
    selectedModifierOptionIds: z.array(z.string()).max(50).optional()
  })).min(1).max(100),
  couponCode: z.string().optional(),
  paymentMethod: z.nativeEnum(PaymentMethod),
  paymentRail: z.literal('youpi').optional(),
  customerNotes: z.string().max(500).optional(),
  walletApply: z.number().nonnegative().optional(),
  loyaltyApply: z.number().nonnegative().optional(),
  // New fulfillment fields. All optional — when absent placeOrder defaults to
  // DELIVERY, preserving the existing behaviour exactly. The server enforces
  // every business rule (reservation ownership, deposit credit, scheduling
  // window); these just carry the customer's choice through.
  fulfillmentType: z.nativeEnum(FulfillmentType).optional(),
  scheduledFor: z.string().datetime().optional().nullable(),
  reservationId: z.string().optional().nullable()
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  // Customers must have an OTP-verified phone (delivery contact) to order.
  const phoneGate = phoneGateResponse(session, '/checkout');
  if (phoneGate) return phoneGate;

  const parsed = parseOrJsonError(Body, await req.json());
  if (parsed instanceof Response) return parsed;
  const body = parsed;

  // Refuse before the order exists and holds the customer's coupon, wallet and points. (Flavrly PG has its own check.)
  if (isOnlineMethod(body.paymentMethod) && body.paymentRail !== 'youpi') {
    try {
      const branch = await prisma.branch.findUnique({ where: { id: body.branchId }, select: { restaurantId: true } });
      if (branch) await paymentProvider(branch.restaurantId);
    } catch (e) {
      log.error({ err: (e as Error).message, branchId: body.branchId }, 'order refused: no gateway can take the payment');
      return Response.json({ error: 'Online payment is not available for this restaurant right now. Please choose another way to pay.' }, { status: 409 });
    }
  }

  try {
    const result = await placeOrder({
      branchId: body.branchId,
      customerId: session.user.id,
      addressId: body.addressId,
      items: body.items,
      // The customer-entered code is fed to BOTH engines: `couponCode` hits the
      // legacy Coupon table, `offerCode` hits the new Offer engine (where codes
      // like TEST99 / WELCOME50 live). Whichever recognises it applies; auto
      // offers always resolve server-side regardless of any code.
      couponCode: body.couponCode,
      offerCode: body.couponCode,
      paymentMethod: body.paymentMethod,
      paymentRail: body.paymentRail,
      customerNotes: body.customerNotes,
      walletApply: body.walletApply,
      loyaltyApply: body.loyaltyApply,
      fulfillmentType: body.fulfillmentType,
      scheduledFor: body.scheduledFor,
      reservationId: body.reservationId
    });
    return Response.json({
      orderId: result.order.id,
      orderCode: result.order.code,
      fulfillmentType: result.order.fulfillmentType,
      pickupCode: result.order.pickupCode,
      scheduledFor: result.order.scheduledFor,
      payment: result.payment,
      // Set only when the order committed but the gateway checkout could not be
      // opened. The client routes to order tracking, where the customer can
      // retry via POST /api/orders/[id]/pay.
      paymentError: 'paymentError' in result ? result.paymentError : undefined
    });
  } catch (err) {
    const message = (err as Error).message || 'Failed to place order';
    // Ids only: the request body carries customer address/phone (PII).
    log.error({ err: message, branchId: (body as { branchId?: unknown } | null)?.branchId ?? null, stack: (err as Error).stack }, 'placeOrder failed');
    if (err instanceof PgUnavailableError) return Response.json({ error: message }, { status: 409 });
    if (err instanceof CheckoutRejectedError || err instanceof BenefitUnavailableError) {
      return Response.json({ error: message }, { status: 400 });
    }
    return Response.json({ error: 'Failed to place order' }, { status: 500 });
  }
}
