import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireCapabilityApi, requireSuperAdminApi } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { refundOrder, RefundError } from '@/server/refunds';
import { clientIp } from '@/server/http/client-ip';

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      items: true,
      customer: { select: { id: true, name: true, phone: true, email: true } },
      address: true,
      branch: { include: { restaurant: { select: { id: true, name: true, slug: true } } } },
      assignment: { include: { rider: { select: { id: true, vehicleType: true, vehicleNumber: true, user: { select: { id: true, name: true, phone: true } } } } } },
      payments: true,
      codCollection: { select: { status: true, amountCollected: true, notes: true } },
      statusEvents: { orderBy: { createdAt: 'asc' } },
      refunds: { orderBy: { createdAt: 'desc' } }
    }
  });
  if (!order) return new Response('Not found', { status: 404 });
  // Raw gateway payloads stay on the server.
  const bare = <T extends { providerData: unknown }>({ providerData: _, ...rest }: T) => rest;
  // Handover codes prove a delivery or pickup happened, so staff screens never get them.
  const { deliveryOtp: _d, pickupCode: _p, ...safe } = order;
  return Response.json({ ...safe, payments: order.payments.map(bare), refunds: order.refunds.map(bare) });
}

const RefundBody = z.object({
  amount: z.number().positive(),
  destination: z.enum(['WALLET', 'ORIGINAL_PAYMENT']).default('ORIGINAL_PAYMENT'),
  reason: z.string().max(300).optional()
});

/**
 * POST /api/platform/orders/[id]/refund-ish — issue a refund on this order.
 * Defaults to the original payment method. A caller must name the wallet, which is
 * for cash and wallet orders or when the customer asked for it. Super-admin only.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;

  let body: z.infer<typeof RefundBody>;
  try {
    body = RefundBody.parse(await req.json());
  } catch {
    return Response.json({ ok: false, message: 'Invalid refund request.' }, { status: 400 });
  }

  const ip = clientIp(req.headers);
  try {
    const result = await refundOrder({
      orderId: id,
      amount: body.amount,
      destination: body.destination,
      reason: body.reason ?? null,
      actorId: session?.user?.id,
      actorRole: session?.user?.role,
      ipAddress: ip
    });
    return Response.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof RefundError) {
      return Response.json({ ok: false, message: e.message }, { status: e.status });
    }
    throw e;
  }
}
