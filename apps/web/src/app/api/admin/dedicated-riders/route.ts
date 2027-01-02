/**
 * GET  /api/admin/dedicated-riders
 * POST /api/admin/dedicated-riders
 *
 * GET  — lists the RiderProfile records currently DEDICATED to this
 *        restaurant (resolved from the ADMIN's session).
 * POST — { phone } — asks the approved rider with this number to ride only for
 *        this restaurant. The change is made when the rider says yes
 *        (POST /api/rider/dedicated). The answer never says whether the number
 *        belongs to a rider, so this cannot be used to look people up.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { askToBeDedicated } from '@/server/dedicated-request';
import { requestMeta } from '@/server/http/client-ip';
import { rateLimit } from '@/server/http/rate-limit';
import { toIndianMobileE164 } from '@/server/phone';
import { findUserByPhone } from '@/server/user-lookup';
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
  const rl = await rateLimit(req, { name: 'dedicated-ask', limit: 20, windowMs: 86_400_000, key: restaurant.id, ignoreIp: true });
  if (!rl.ok) return rl.response;

  const parsed = PostBody.safeParse(await req.json().catch(() => null));
  const phone = parsed.success ? toIndianMobileE164(parsed.data.phone) : null;
  if (!phone) return Response.json({ error: 'Enter a valid phone number.' }, { status: 400 });

  const user = await findUserByPhone(phone, 'RIDER');
  const profile = user && (await prisma.riderProfile.findUnique({
    where: { userId: user.id },
    include: { user: { select: { deletedAt: true, suspendedAt: true } }, branch: { select: { restaurantId: true } } }
  }));
  const own = !!profile && (profile.branch?.restaurantId === restaurant.id || profile.dedicatedRestaurantId === restaurant.id);
  const ask = profile && (await askToBeDedicated(profile, restaurant));
  // Only about a rider of this restaurant may the answer say more: for any other number it is the same, whoever has it.
  if (own && ask && 'error' in ask) return Response.json({ error: ask.error }, { status: 409 });

  // Written for every number, so the list of asked numbers does not show which of them are riders.
  const ending = phone.slice(-4);
  await audit('rider.dedicated.ask', {
    actorId: gate.user.id, actorRole: gate.user.role, restaurantId: restaurant.id, entityType: 'RiderProfile', entityId: profile?.id ?? null,
    after: { ending }, ...requestMeta(req.headers)
  });
  // Not awaited for other numbers: the time of the answer would tell.
  const riderTold = own && ask && 'told' in ask ? await ask.told : undefined;
  return Response.json({ asked: { ending, at: new Date().toISOString() }, riderTold }, { status: 202 });
}
