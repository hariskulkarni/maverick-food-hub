/**
 * GET /api/admin/reservations          — list the reservations of all branches
 * GET /api/admin/reservations?status=X — filter to a single status
 *
 * Upcoming-first ordering (soonest reservedAt first). Scoped to the signed-in
 * admin's restaurant. ADMIN only.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { ReservationStatus } from '@prisma/client';
import { requireRestaurant } from '@/server/tenancy';
import { serialize } from './_helpers';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();

  const statusParam = req.nextUrl.searchParams.get('status');
  const where: any = { branch: { restaurantId: restaurant.id } };
  if (statusParam && (Object.values(ReservationStatus) as string[]).includes(statusParam)) {
    where.status = statusParam;
  }

  const reservations = await prisma.reservation.findMany({
    where,
    orderBy: { reservedAt: 'asc' },
    include: {
      branch: { select: { id: true, name: true } },
      table: { select: { id: true, name: true, capacity: true } },
      customer: { select: { id: true, name: true, phone: true, email: true } }
    }
  });

  return Response.json({ reservations: serialize(reservations) });
}
