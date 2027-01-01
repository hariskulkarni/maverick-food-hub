/**
 * POST /api/rider/assignments/[id]/reach-customer
 * Rider taps "I'm at the customer's door" — transitions order to
 * RIDER_REACHED_CUSTOMER so customer sees "Rider is at your door" and the
 * OTP-entry flow becomes the primary action on the rider side.
 *
 * Tenancy: rider must own the assignment.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { transitionOrder } from '@/server/orders';
import { OrderEventSource, OrderEventType } from '@prisma/client';
import { recordOrderEvent } from '@/server/dispatch/events';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const profile = await prisma.riderProfile.findUnique({ where: { userId: session.user.id } });
  const a = await prisma.riderAssignment.findUnique({ where: { id } });
  if (!a || !profile || a.riderId !== profile.id) return new Response('Not found', { status: 404 });
  if (a.status === 'ACCEPTED') {
    return Response.json({ error: 'Pick up the order first.' }, { status: 409 });
  }
  if (a.status !== 'PICKED_UP') {
    return Response.json({ error: 'This delivery is no longer active.' }, { status: 409 });
  }

  if (!a.notes?.includes('[reached-customer')) {
    await prisma.riderAssignment.update({
      where: { id: a.id },
      data: { notes: ((a.notes ?? '') + '\n[reached-customer ' + new Date().toISOString() + ']').trim() }
    });
  }
  await recordOrderEvent({
    orderId: a.orderId,
    type: OrderEventType.ARRIVED_CUSTOMER,
    source: OrderEventSource.RIDER,
    actorId: session.user.id,
    riderId: profile.id,
    lat: profile.currentLat,
    lng: profile.currentLng,
  });
  try {
    await transitionOrder(a.orderId, 'RIDER_REACHED_CUSTOMER' as any, { actorId: session.user.id, eventSource: OrderEventSource.RIDER });
  } catch {
    // Idempotent / already past — non-fatal.
  }
  return Response.json({ ok: true });
}
