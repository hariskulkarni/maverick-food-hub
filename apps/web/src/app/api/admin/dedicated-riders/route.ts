/**
 * GET  /api/admin/dedicated-riders
 * POST /api/admin/dedicated-riders
 *
 * GET  — lists the RiderProfile records currently DEDICATED to this
 *        restaurant (resolved from the ADMIN's session).
 * POST — { phone } — asks an APPROVED rider who already belongs to this
 *        restaurant (attached to one of its branches) to ride only for it. The
 *        change is made when the rider says yes (POST /api/rider/dedicated).
 *        Any other number gets the same 404.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { CASH_BEFORE_DEDICATED_ERROR, codCashInHand } from '@/server/rider-cod';
import { findUserByPhone } from '@/server/user-lookup';
import { tellRider } from '@/server/rider-messaging';
import { ridesFor } from '@/server/restaurant-riders';
import { requireRestaurant } from '@/server/tenancy';
import { requireRestaurantAdminApi } from '@/server/api-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function serialize(r: any) {
  return {
    id: r.id,
    name: r.user?.name ?? null,
    phone: r.user?.phone ?? null,
    isOnline: r.isOnline,
    rating: r.rating,
    totalDeliveries: r.totalDeliveries,
    vehicleType: r.vehicleType ?? null,
    vehicleNumber: r.vehicleNumber ?? null,
    approvedAt: r.approvedAt
  };
}

export async function GET() {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();

  const riders = await prisma.riderProfile.findMany({
    where: { riderType: 'DEDICATED', dedicatedRestaurantId: restaurant.id },
    include: { user: { select: { name: true, phone: true } } },
    orderBy: [{ isOnline: 'desc' }, { totalDeliveries: 'desc' }]
  });

  return Response.json({ riders: riders.map(serialize) });
}

const PostBody = z.object({
  phone: z.string().trim().min(4).max(20)
});

export async function POST(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();

  let data;
  try {
    data = PostBody.parse(await req.json());
  } catch {
    return Response.json({ error: 'Enter a valid phone number.' }, { status: 400 });
  }

  // Only a rider who already belongs to this restaurant. Every other number gets
  // one answer, so this cannot be used to look people up or take another
  // restaurant's rider.
  const user = await findUserByPhone(data.phone, 'RIDER');
  const profile = user && (await prisma.riderProfile.findFirst({
    where: { userId: user.id, ...ridesFor(restaurant.id) },
    include: { user: { select: { name: true, phone: true } } }
  }));

  if (!profile) {
    return Response.json(
      { error: 'No rider of your restaurant has this number. Add them with "Add rider" first, or ask Flavrly support to assign a Flavrly rider to you.' },
      { status: 404 }
    );
  }

  if (!profile.approvedAt) {
    return Response.json(
      { error: 'This rider has not been approved by the platform yet.' },
      { status: 409 }
    );
  }

  if (
    profile.riderType === 'DEDICATED' &&
    profile.dedicatedRestaurantId &&
    profile.dedicatedRestaurantId !== restaurant.id
  ) {
    return Response.json(
      { error: 'This rider is already dedicated to another restaurant.' },
      { status: 409 }
    );
  }

  if (profile.riderType === 'DEDICATED' && profile.dedicatedRestaurantId === restaurant.id) {
    return Response.json(
      { error: 'This rider is already dedicated to your restaurant.' },
      { status: 409 }
    );
  }

  if (profile.riderType === 'FLEET' && (await codCashInHand(prisma, profile.id)) > 0) {
    return Response.json({ error: CASH_BEFORE_DEDICATED_ERROR }, { status: 409 });
  }

  if (profile.dedicatedAskedRestaurantId === restaurant.id) {
    return Response.json({ error: 'You have already asked this rider. They have not answered yet.' }, { status: 409 });
  }
  await prisma.riderProfile.update({ where: { id: profile.id }, data: { dedicatedAskedRestaurantId: restaurant.id } });
  const riderTold = await tellRider(
    profile.id,
    `${restaurant.name} asks you to ride only for them. You would then get orders only from them or their group. You may say no. To answer, sign in at flavrly.in/rider and open Home.`,
  );

  return Response.json({ asked: { id: profile.id, name: profile.user.name }, riderTold }, { status: 202 });
}
