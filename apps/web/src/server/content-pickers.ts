/** The lists to choose from on the brand and discovery pages of the platform team, shared with the staff app. */
import { prisma } from '@/server/db';
import { log } from '@/server/log';

/** Unassigned, ACTIVE-only restaurants for the brand picker. */
export async function unassignedRestaurants() {
  const rows = await prisma.restaurant.findMany({
    where: { brandId: null, status: 'ACTIVE' },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, slug: true, cuisine: true, _count: { select: { branches: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, cuisine: r.cuisine, branchCount: r._count.branches }));
}

export type OfferLifecycle = 'active' | 'scheduled' | 'paused' | 'expired';
export const offerLifecycle = (o: { isActive: boolean; validFrom: Date | null; validTo: Date | null }, now: Date): OfferLifecycle =>
  !o.isActive ? 'paused' : o.validFrom && o.validFrom > now ? 'scheduled' : o.validTo && o.validTo <= now ? 'expired' : 'active';

/**
 * Offers to pin and restaurants to feature. Every offer is listed, also a paused or scheduled one: the storefront
 * filters by date and state itself, so an offer of tomorrow can be pinned today.
 */
export async function discoveryPickers(now = new Date()) {
  const [offers, restaurants] = await Promise.all([
    prisma.offer.findMany({
      orderBy: [{ isActive: 'desc' }, { priority: 'desc' }, { createdAt: 'desc' }],
      take: 500,
      select: { id: true, name: true, code: true, type: true, isActive: true, validFrom: true, validTo: true, restaurantId: true, restaurant: { select: { name: true } } },
    }).catch((e) => {
      // An empty picker looks the same as "no offers", so the reason goes to the log.
      log.error({ err: e }, 'discovery-cms: failed to list offers for picker');
      return [];
    }),
    prisma.restaurant.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { id: true, name: true, cuisine: true }, take: 500 }),
  ]);
  return {
    offers: offers.map((o) => ({
      id: o.id, name: o.name, code: o.code ?? null, type: o.type as string, lifecycle: offerLifecycle(o, now),
      scope: o.restaurantId ? o.restaurant?.name ?? 'Restaurant-scoped' : 'Platform-wide',
    })),
    restaurants,
  };
}
