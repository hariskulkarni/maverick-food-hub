/**
 * GET /api/app/admin/session — who is signed in to the Flavrly Admin app (`Me` in apps/admin-native/lib/session.tsx).
 *
 * `restaurants` holds only restaurants this login may run in the console: an admin of it, and open for work
 * (the website shows nothing but a notice for the others). `activeRestaurantId` is the one the server uses for the
 * next calls, or null when that one is not in the list; the app then picks one with POST /api/admin/active-restaurant.
 */
import { cookies } from 'next/headers';
import { Role } from '@prisma/client';
import { auth } from '@/server/auth';
import { forbidden, unauthenticated } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { STAFF_BRANCH_ORDER } from '@/server/branch-pause';
import { ROLE_CAPABILITIES } from '@/server/permissions';
import { ADMIN_APP_ROLES } from '@/server/sessions';
import { ACTIVE_RESTAURANT_COOKIE, accessibleSet } from '@/server/tenancy';
import { waitingToGoLive } from '@/lib/onboarding/approval';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = (await auth())?.user;
  if (!user) return unauthenticated();
  if (!ADMIN_APP_ROLES.includes(user.role)) {
    return forbidden('This app is for restaurant admins and the Flavrly team. Use the customer site, the kitchen screen or the rider app.');
  }

  const all = user.role === Role.ADMIN ? [...(await accessibleSet(user.id)).values()] : [];
  const mine = all.filter((e) => e.role === Role.ADMIN && (e.restaurant.status === 'ACTIVE' || waitingToGoLive(e.restaurant))).map((e) => e.restaurant);
  const branches = mine.length
    ? await prisma.branch.findMany({ where: { restaurantId: { in: mine.map((r) => r.id) } }, select: { id: true, name: true, restaurantId: true }, orderBy: STAFF_BRANCH_ORDER })
    : [];
  // The same rule as activeMembership(): the cookie when it is one of theirs, else the first.
  const chosen = (await cookies()).get(ACTIVE_RESTAURANT_COOKIE)?.value;
  const active = (all.find((e) => e.restaurant.id === chosen) ?? all[0])?.restaurant.id;

  return Response.json(
    {
      id: user.id,
      name: user.name ?? null,
      email: user.email ?? null,
      role: user.role,
      can: [...ROLE_CAPABILITIES[user.role]],
      restaurants: mine.map((r) => ({ id: r.id, name: r.name, branches: branches.filter((b) => b.restaurantId === r.id).map(({ id, name }) => ({ id, name })) })),
      activeRestaurantId: mine.some((r) => r.id === active) ? active : null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
