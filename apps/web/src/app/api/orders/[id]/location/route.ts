import { NextRequest } from 'next/server';
import type { OrderStatus } from '@prisma/client';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { currentRestaurant } from '@/server/tenancy';
import { TRAIL_POINT } from '@/server/rider-insights/path';

/** While the rider is on this order. Outside it their position is private. */
const RIDER_ON_ORDER: OrderStatus[] = [
  'RIDER_ASSIGNED', 'RIDER_REACHED_RESTAURANT', 'PICKED_UP', 'OUT_FOR_DELIVERY',
  'RIDER_REACHED_CUSTOMER', 'DELIVERY_OTP_FAILED', 'CUSTOMER_UNREACHABLE'
];

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const order = await prisma.order.findUnique({
    where: { id },
    include: { assignment: { include: { rider: true } }, branch: { select: { restaurantId: true } } }
  });
  if (!order) return new Response('Not found', { status: 404 });
  // H4: scope by role. Previously only CUSTOMER was ownership-checked and every
  // other role could read any order's 200-point GPS trail across all tenants.
  const role = session.user.role;
  let allowed = false;
  if (role === 'CUSTOMER') {
    allowed = order.customerId === session.user.id;
  } else if (role === 'SUPER_ADMIN') {
    allowed = true;
  } else if (role === 'ADMIN' || role === 'KITCHEN') {
    const r = await currentRestaurant();
    allowed = !!r && order.branch.restaurantId === r.id;
  } else if (role === 'RIDER') {
    allowed = order.assignment?.rider?.userId === session.user.id;
  }
  if (!allowed) return new Response('Forbidden', { status: 403 });
  const shown = role === 'SUPER_ADMIN' || RIDER_ON_ORDER.includes(order.status);
  const at = shown ? order.assignment?.rider : null;
  const rider = at?.currentLat != null && at?.currentLng != null ? { lat: at.currentLat, lng: at.currentLng } : null;
  // The customer's page draws only where the rider is now, so where they have been stays here.
  if (role === 'CUSTOMER') return Response.json({ rider });
  if (!shown) return Response.json({ rider, trail: [] });
  const pings = await prisma.deliveryLocationPing.findMany({
    where: { orderId: id, AND: [TRAIL_POINT] },
    orderBy: { createdAt: 'asc' },
    take: 200,
    select: { lat: true, lng: true }
  });
  return Response.json({ rider, trail: pings });
}
