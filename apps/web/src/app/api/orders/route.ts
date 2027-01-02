import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { placeOrder, PgUnavailableError, CheckoutRejectedError, TotalChangedError } from '@/server/orders';
import { BenefitUnavailableError } from '@/server/order-benefits';
import { MenuSelectionError } from '@/server/menu-selections';
import { PaymentMethod, FulfillmentType, type Order } from '@prisma/client';
import { MAX_PER_DISH, PAYABLE_ORDER_STATUSES } from '@/lib/checkout-helpers';
import { prisma } from '@/server/db';
import { paymentProvider } from '@/server/payments';
import { inTestMode } from '@/server/payments/mode';
import { isOnlineMethod, startOnlinePayment, type OnlinePaymentSession } from '@/server/payments/online';
import { log } from '@/server/log';
import { parseOrJsonError } from '@/server/zod-helpers';
import { phoneGateResponse } from '@/server/customer-phone';
import { rateLimit } from '@/server/http/rate-limit';

const Body = z.object({
  branchId: z.string(),
  addressId: z.string().optional(),
  items: z.array(z.object({
    menuItemId: z.string().optional(),
    comboId: z.string().optional(),
    // P2-16: bounded so a huge quantity / note is a 400, not a Decimal overflow 500.
    quantity: z.number().int().positive().max(MAX_PER_DISH),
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
  /** The total on the customer's screen. Pages opened before this was added do not send it. */
  expectedTotal: z.number().nonnegative().optional(),
  /** The page showed the test mode notice. Pages opened before a switch to test mode do not send it. */
  testMode: z.boolean().optional(),
  // New fulfillment fields. All optional — when absent placeOrder defaults to
  // DELIVERY, preserving the existing behaviour exactly. The server enforces
  // every business rule (reservation ownership, deposit credit, scheduling
  // window); these just carry the customer's choice through.
  fulfillmentType: z.nativeEnum(FulfillmentType).optional(),
  scheduledFor: z.string().datetime().optional().nullable(),
  reservationId: z.string().optional().nullable(),
  /** One id per checkout attempt: sending it again returns the order it already made. */
  clientRequestId: z.string().regex(/^[\w-]{8,64}$/).optional()
});

const isPayable = (status: string) => (PAYABLE_ORDER_STATUSES as readonly string[]).includes(status);

const reply = (order: Order, payment: OnlinePaymentSession | null, paymentError?: string) =>
  Response.json({
    orderId: order.id,
    orderCode: order.code,
    fulfillmentType: order.fulfillmentType,
    // Without the payment the kitchen never sees the order, so there is nothing to collect yet.
    pickupCode: isPayable(order.status) ? null : order.pickupCode,
    scheduledFor: order.scheduledFor,
    payment,
    // Set only when the order committed but the gateway checkout could not be
    // opened. The client routes to order tracking, where the customer can
    // retry via POST /api/orders/[id]/pay.
    paymentError
  });

/** The answer to a repeated request: the same order, with a payment session if it still needs one. */
async function repeat(order: Order, rail?: 'youpi'): Promise<Response> {
  if (!isOnlineMethod(order.paymentMethod) || !isPayable(order.status)) return reply(order, null);
  try {
    return reply(order, await startOnlinePayment(order.id, { rail }));
  } catch (e) {
    // Opening a session checks earlier payments first, so the order may turn out to be paid.
    const now = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true } });
    return isPayable(now.status) ? reply(order, null, (e as Error).message) : reply(order, null);
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  // Customers must have an OTP-verified phone (delivery contact) to order.
  const phoneGate = phoneGateResponse(session, '/checkout');
  if (phoneGate) return phoneGate;

  // Per person, on any network: a script must not flood a kitchen with cash orders.
  const rl = await rateLimit(req, { name: 'place-order', limit: 20, windowMs: 600_000, key: session.user.id, ignoreIp: true });
  if (!rl.ok) return rl.response;

  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  // The total is no part of the stored value: after a lost answer and a new price, pressing again must still find the order.
  const { clientRequestId, expectedTotal, testMode = false, ...body } = parsed;
  // The cart is part of the stored value, so a changed cart is a new order even under the same id. So is the mode:
  // a page loaded again after the switch must not get the test order back as its real one.
  const requestKey = clientRequestId && `${clientRequestId}.${crypto.createHash('sha256').update(JSON.stringify(testMode ? { ...body, testMode } : body)).digest('hex').slice(0, 32)}`;
  const alreadyPlaced = async () =>
    requestKey
      ? prisma.order.findUnique({ where: { customerId_clientRequestId: { customerId: session.user.id, clientRequestId: requestKey } } })
      : null;
  const earlier = await alreadyPlaced();
  if (earlier) return repeat(earlier, body.paymentRail);

  // Refuse before the order exists and holds the customer's coupon, wallet and points. (Flavrly PG has its own check.)
  // After a switch placeOrder says so itself, which helps more than "choose another way to pay".
  if (isOnlineMethod(body.paymentMethod) && body.paymentRail !== 'youpi' && testMode === (await inTestMode())) {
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
      expectTest: testMode,
      walletApply: body.walletApply,
      loyaltyApply: body.loyaltyApply,
      expectedTotal,
      fulfillmentType: body.fulfillmentType,
      scheduledFor: body.scheduledFor,
      reservationId: body.reservationId,
      clientRequestId: requestKey
    });
    return reply(result.order, result.payment, 'paymentError' in result ? result.paymentError : undefined);
  } catch (err) {
    // Two posts at once: the unique index, or a coupon or balance the first one used, stopped this one.
    const first = await alreadyPlaced().catch(() => null);
    if (first) return repeat(first, body.paymentRail);
    if (err instanceof TotalChangedError) return Response.json({ error: err.message, code: 'TOTAL_CHANGED', total: err.total }, { status: 409 });
    const message = (err as Error).message || 'Failed to place order';
    // Ids only: the request body carries customer address/phone (PII).
    log.error({ err: message, branchId: (body as { branchId?: unknown } | null)?.branchId ?? null, stack: (err as Error).stack }, 'placeOrder failed');
    if (err instanceof PgUnavailableError) return Response.json({ error: message }, { status: 409 });
    if (err instanceof CheckoutRejectedError || err instanceof BenefitUnavailableError || err instanceof MenuSelectionError) {
      // Delivery refusals carry a machine code in front ("ZONE_UNAVAILABLE: ..."), as in the quote.
      return Response.json({ error: message.replace(/^[A-Z_]+: /, '') }, { status: 400 });
    }
    return Response.json({ error: 'Failed to place order' }, { status: 500 });
  }
}
