/**
 * POST /api/rider/assignments/[id]/take-cash: the customer will pay cash after all.
 *
 * Closes the open payment page and only then tells the rider to take cash. `state` is one of CashAnswer
 * (server/payments/cash-instead.ts); `message` is the text for the rider.
 */
import { NextRequest } from 'next/server';
import { AssignmentStatus, PaymentMethod } from '@prisma/client';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { rateLimit } from '@/server/http/rate-limit';
import { takeCashInstead } from '@/server/payments/cash-instead';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rl = await rateLimit(req, { name: 'rider-take-cash', limit: 20, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const { id } = await params;
  const a = await prisma.riderAssignment.findFirst({
    where: { id, rider: { userId: session.user.id } },
    select: { riderId: true, status: true, order: { select: { id: true, paymentMethod: true } } },
  });
  if (!a) return new Response('Not found', { status: 404 });
  if (a.order.paymentMethod !== PaymentMethod.COD) {
    return Response.json({ error: 'This order is not cash on delivery.', reason: 'not_cod' }, { status: 400 });
  }
  if (a.status !== AssignmentStatus.ACCEPTED && a.status !== AssignmentStatus.PICKED_UP) {
    return Response.json({ error: 'This delivery is no longer in progress.', reason: 'not_active' }, { status: 409 });
  }

  const { answer, message } = await takeCashInstead(a.order.id, a.riderId);
  if (answer === 'GONE') return Response.json({ error: message, reason: 'not_active' }, { status: 409 });
  return Response.json({ state: answer, message });
}
