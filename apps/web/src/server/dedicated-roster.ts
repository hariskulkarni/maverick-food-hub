/** The riders page of a restaurant (/admin/riders and the staff app): its own riders, who was asked, and the dispatch mode. */
import { prisma } from './db';
import { dedicatedWaitStart } from './dedicated-request';
import { resolveGroupContext } from './group-scope';
import type { requireTenantAdmin } from './tenancy';

/** Riders are shared across a group: a group parent sees the riders of every restaurant in it. */
export async function loadDedicatedRoster(restaurant: Awaited<ReturnType<typeof requireTenantAdmin>>) {
  const group = await resolveGroupContext(restaurant.id);
  const restaurantIds = group.restaurantIds.length ? group.restaurantIds : [restaurant.id];
  const restaurantNameById = new Map(group.restaurants.map((r) => [r.id, r.name]));
  // From the log and not from the riders: a number that belongs to nobody is listed the same way.
  const asks = await prisma.auditLog.findMany({
    where: { action: 'rider.dedicated.ask', restaurantId: { in: restaurantIds }, createdAt: { gt: dedicatedWaitStart() } },
    orderBy: { createdAt: 'desc' },
    select: { after: true, createdAt: true }
  });
  const riders = await prisma.riderProfile.findMany({
    where: { riderType: 'DEDICATED', dedicatedRestaurantId: { in: restaurantIds } },
    select: {
      id: true, isOnline: true, rating: true, totalDeliveries: true, vehicleType: true, vehicleNumber: true, approvedAt: true, dedicatedRestaurantId: true,
      user: { select: { name: true, phone: true } }
    },
    orderBy: [{ isOnline: 'desc' }, { totalDeliveries: 'desc' }]
  });
  const asked = new Map<string, string>(); // last digits → newest date
  for (const a of asks) {
    const { ending } = a.after as { ending: string };
    if (!asked.has(ending) && !riders.some((r) => r.user.phone?.endsWith(ending))) asked.set(ending, a.createdAt.toISOString());
  }
  return {
    isGroup: group.isGroup,
    asked: [...asked].map(([ending, at]) => ({ ending, at })),
    riders: riders.map(({ user, dedicatedRestaurantId, ...r }) => ({
      ...r,
      name: user.name,
      phone: user.phone,
      // Only the restaurant a rider is dedicated to may end that (DELETE /api/admin/dedicated-riders/[id]).
      own: dedicatedRestaurantId === restaurant.id,
      restaurantName: dedicatedRestaurantId ? restaurantNameById.get(dedicatedRestaurantId) ?? null : null
    })),
    dispatch: { riderDispatchMode: restaurant.riderDispatchMode, fleetFallbackMinutes: restaurant.fleetFallbackMinutes }
  };
}
