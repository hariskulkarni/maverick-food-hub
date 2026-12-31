/**
 * POST /api/rider/assignments/[id]/reach-restaurant
 * Rider taps "I'm at the restaurant" — we flip the order into the
 * RIDER_REACHED_RESTAURANT visibility state so kitchen/admin can see the
 * rider waiting. The assignment row's own status stays ACCEPTED (PICKED_UP
 * comes later); we just stamp a notes flag so the UI knows we've reached.
 *
 * Tenancy: rider must own the assignment.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { transitionOrder } from '@/server/orders';
import { publish } from '@/server/realtime';
import { groupOrderChannel } from '@/server/group-scope';
import { OrderEventSource, OrderEventType } from '@prisma/client';
import { recordOrderEvent } from '@/server/dispatch/events';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const profile = await prisma.riderProfile.findUnique({ where: { userId: session.user.id } });
  const a = await prisma.riderAssignment.findUnique({
    where: { id },
    include: { order: { select: { branchId: true, branch: { select: { restaurantId: true, restaurant: { select: { parentId: true } } } } } } },
  });
  if (!a || !profile || a.riderId !== profile.id) return new Response('Not found', { status: 404 });
  if (a.status !== 'ACCEPTED' && a.status !== 'PICKED_UP') {
    return Response.json({ error: 'This delivery is no longer active.' }, { status: 409 });
  }

  // Stamp a marker on the assignment so we can show "Waiting at restaurant" badge.
  // We keep AssignmentStatus on ACCEPTED — picked-up is a separate explicit step.
  const first = !a.notes?.includes('[reached-restaurant');
  if (first) {
    await prisma.riderAssignment.update({
      where: { id: a.id },
      data: { notes: ((a.notes ?? '') + '\n[reached-restaurant ' + new Date().toISOString() + ']').trim() }
    });
  }
  // Telemetry milestone is recorded directly: a pool-claimed order is still
  // READY, from which the status machine does not allow RIDER_REACHED_RESTAURANT.
  await recordOrderEvent({
    orderId: a.orderId,
    type: OrderEventType.ARRIVED_RESTAURANT,
    source: OrderEventSource.RIDER,
    actorId: session.user.id,
    riderId: profile.id,
    lat: profile.currentLat,
    lng: profile.currentLng,
  });
  try {
    await transitionOrder(a.orderId, 'RIDER_REACHED_RESTAURANT' as any, { actorId: session.user.id, eventSource: OrderEventSource.RIDER });
  } catch {
    // The order stays as it is (usually READY). Tell the kitchen anyway, once: its "rider is here" sound waits for this.
    if (first && a.status === 'ACCEPTED') {
      const event = { kind: 'status' as const, orderId: a.orderId, status: 'RIDER_REACHED_RESTAURANT', at: new Date().toISOString() };
      publish(`branch:${a.order.branchId}:orders`, event);
      publish(groupOrderChannel(a.order.branch.restaurant?.parentId ?? a.order.branch.restaurantId), event);
    }
  }
  return Response.json({ ok: true });
}
