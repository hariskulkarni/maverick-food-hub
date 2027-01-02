/**
 * POST /api/support/tickets
 * Authenticated users (customer / rider / etc) open a support ticket.
 * The ticket gets tied to the user via the appropriate column based on role.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { Role, TicketType } from '@prisma/client';
import { rateLimit } from '@/server/http/rate-limit';
import { parseOrJsonError } from '@/server/zod-helpers';
import { userCanAccessRestaurant } from '@/server/tenancy';
import { pushToPlatformOps } from '@/server/safety/staff-alert';
import { changed } from '@/server/changes';

const Body = z.object({
  orderId: z.string().trim().max(64).optional(),
  type: z.nativeEnum(TicketType),
  message: z.string().min(3).max(2000)
});

export async function POST(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'support-tickets', limit: 10, windowMs: 600_000 });
  if (!rl.ok) return rl.response;

  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;

  // Resolve role-specific fields. RIDERs map to riderId via RiderProfile.
  let restaurantId: string | undefined;
  let riderId: string | undefined;
  let customerId: string | undefined;

  if (session.user.role === Role.RIDER) {
    const profile = await prisma.riderProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
    riderId = profile?.id;
  } else if (session.user.role === Role.ADMIN || session.user.role === Role.KITCHEN) {
    const membership = await prisma.restaurantUser.findFirst({ where: { userId: session.user.id }, select: { restaurantId: true } });
    restaurantId = membership?.restaurantId;
  } else {
    customerId = session.user.id;
  }

  // Link the order only if it is theirs. People type this by hand (id or code), so a wrong one still
  // opens the ticket and support sees what was typed.
  let orderId: string | undefined;
  let message = body.message;
  if (body.orderId) {
    const order = await prisma.order.findFirst({
      where: { OR: [{ id: body.orderId }, { code: body.orderId }] },
      select: { id: true, customerId: true, branchId: true, branch: { select: { restaurantId: true } }, assignment: { select: { riderId: true } } }
    });
    const theirs = order && (
      customerId ? session.user.role === Role.SUPER_ADMIN || order.customerId === customerId
      : riderId ? order.assignment?.riderId === riderId
      : !!restaurantId && (await userCanAccessRestaurant(session.user.id, order.branch.restaurantId, order.branchId))
    );
    if (theirs) {
      orderId = order.id;
      restaurantId ??= order.branch.restaurantId;
    } else {
      message += `\n\n[Order given, not matched to this account: ${body.orderId}]`;
    }
  }

  const ticket = await prisma.supportTicket.create({
    data: {
      orderId,
      type: body.type,
      message,
      customerId,
      riderId,
      restaurantId
    },
    select: { id: true, status: true, createdAt: true }
  });
  changed('support');
  void pushToPlatformOps({ title: 'New support ticket', body: 'Open Support to read and answer it.', url: '/platform/support', tag: `ticket-${ticket.id}` }, 'support.ticket.staff');
  return Response.json({ ticket });
}
