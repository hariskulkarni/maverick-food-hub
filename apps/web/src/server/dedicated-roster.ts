/** The riders page of a restaurant (/admin/riders and the staff app): its own riders, who was asked, and the dispatch mode. */
import { prisma } from './db';
import { resolveGroupContext } from './group-scope';
import type { requireTenantAdmin } from './tenancy';

/** Riders are shared across a group: a group parent sees the riders of every restaurant in it. */
export async function loadDedicatedRoster(restaurant: Awaited<ReturnType<typeof requireTenantAdmin>>) {
  const group = await resolveGroupContext(restaurant.id);
  const restaurantIds = group.restaurantIds.length ? group.restaurantIds : [restaurant.id];
  const restaurantNameById = new Map(group.restaurants.map((r) => [r.id, r.name]));
  const asked = await prisma.riderProfile.findMany({
    where: { riderType: 'FLEET', dedicatedAskedRestaurantId: { in: restaurantIds } },
    select: { id: true, user: { select: { name: true } } }
  });
  const riders = await prisma.riderProfile.findMany({
    where: { riderType: 'DEDICATED', dedicatedRestaurantId: { in: restaurantIds } },
    select: {
      id: true, isOnline: true, rating: true, totalDeliveries: true, vehicleType: true, vehicleNumber: true, approvedAt: true, dedicatedRestaurantId: true,
      user: { select: { name: true, phone: true } }
    },
    orderBy: [{ isOnline: 'desc' }, { totalDeliveries: 'desc' }]
  });
  return {
    isGroup: group.isGroup,
    asked: asked.map((r) => ({ id: r.id, name: r.user.name })),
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
