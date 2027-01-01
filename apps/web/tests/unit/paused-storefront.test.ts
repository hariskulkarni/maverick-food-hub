/** A paused restaurant keeps its menu page and says why it takes no orders; a suspended one stays hidden. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ restaurant: {} as any, branch: {} as any, ordering: {} as any }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND'); } }));
vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/happy-hours', () => ({ loadRulesForRestaurant: async () => [], minutesUntilHappyHourEnds: () => null }));
vi.mock('@/server/branch-pause', () => ({ STAFF_BRANCH_ORDER: [], branchOrdering: async () => h.ordering }));
vi.mock('@/server/db', () => {
  const none = async () => [];
  return {
    prisma: {
      restaurant: { findUnique: async () => h.restaurant, count: async () => 0 },
      branch: { findMany: none, findFirst: async ({ where }: any) => (where.isActive === undefined || where.isActive === h.branch.isActive ? h.branch : null) },
      offer: { findMany: none },
      category: { findMany: none },
      combo: { findMany: none },
      menuItem: { findMany: none },
      orderItem: { groupBy: none },
      orderFeedback: { aggregate: async () => ({ _avg: { overallRating: null }, _count: { overallRating: 0 } }) }
    }
  };
});

import { loadRestaurantPageData } from '@/app/(customer)/r/[slug]/page-data';

beforeEach(() => {
  h.restaurant = { id: 'r1', slug: 'test-kitchen', name: 'Test Kitchen', status: 'ACTIVE', approvedAt: new Date(), scheduledOrdersEnabled: true };
  h.branch = { id: 'b1', isActive: false, hours: [], fssaiLicenseNumber: null, fssaiExpiresOn: null };
  h.ordering = { open: false, paused: true, message: 'This restaurant has paused orders.' };
});

describe('restaurant page while orders are paused', () => {
  it('stays visible, shows the pause message and offers no order for later', async () => {
    const d = await loadRestaurantPageData('test-kitchen');
    expect(d.openStatus).toMatchObject({ isOpen: false, label: 'This restaurant has paused orders.' });
    expect(d).toMatchObject({ acceptingOrders: false, canOrderForLater: false, isVerified: false, ratingValue: null, fssaiNumber: null });
  });
  it('offers an order for later only when the restaurant allows it', async () => {
    h.ordering = { open: true };
    expect((await loadRestaurantPageData('test-kitchen')).canOrderForLater).toBe(true);
    h.restaurant.scheduledOrdersEnabled = false;
    expect((await loadRestaurantPageData('test-kitchen')).canOrderForLater).toBe(false);
  });
  it('hides a suspended restaurant', async () => {
    h.restaurant.status = 'SUSPENDED';
    await expect(loadRestaurantPageData('test-kitchen')).rejects.toThrow('NOT_FOUND');
  });
});
