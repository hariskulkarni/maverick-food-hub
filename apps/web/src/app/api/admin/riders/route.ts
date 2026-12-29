import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { Role } from '@prisma/client';
import { requireRestaurant } from '@/server/tenancy';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { toIndianMobileE164 } from '@/server/phone';
import { findUserByPhone } from '@/server/user-lookup';
import { ridesFor, PHONE_TAKEN_BY_ACCOUNT } from '@/server/restaurant-riders';
import { parseOrJsonError } from '@/server/zod-helpers';

const Body = z.object({
  name: z.string().min(2),
  phone: z.string().min(8).max(20),
  branchId: z.string(),
  vehicleType: z.string().default('BIKE'),
  vehicleNumber: z.string().optional()
});

export async function POST(req: NextRequest) {
  // Creating riders (and changing a user's role) is an ADMIN action, not KITCHEN.
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const data = parsed;
  const branch = await prisma.branch.findFirst({ where: { id: data.branchId, restaurantId: restaurant.id } });
  if (!branch) return new Response('Branch not in your restaurant', { status: 403 });

  const phone = toIndianMobileE164(data.phone);
  if (!phone) return new Response('Enter a valid 10-digit Indian mobile number.', { status: 400 });

  // Knowing somebody's number gives no power over their account: an existing
  // account keeps its role and name, and only a rider who already belongs to
  // this restaurant can have the branch or vehicle changed.
  const vehicle = { branchId: data.branchId, vehicleType: data.vehicleType, vehicleNumber: data.vehicleNumber };
  const existing = await findUserByPhone(phone, Role.RIDER);
  if (existing) {
    const own = await prisma.riderProfile.findFirst({ where: { userId: existing.id, ...ridesFor(restaurant.id) }, select: { id: true } });
    if (existing.role !== Role.RIDER || !own) return new Response(PHONE_TAKEN_BY_ACCOUNT, { status: 409 });
    await prisma.riderProfile.update({ where: { id: own.id }, data: vehicle });
    return Response.json({ riderId: own.id, userId: existing.id });
  }
  const user = await prisma.user.create({ data: { phone, name: data.name, role: Role.RIDER } });
  const profile = await prisma.riderProfile.create({ data: { userId: user.id, ...vehicle } });
  return Response.json({ riderId: profile.id, userId: user.id });
}
