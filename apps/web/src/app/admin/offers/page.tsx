import { istStartOfDay, istTodayKey } from '@/lib/ist';
import { prisma } from '@/server/db';
import { REVENUE_STATUS_FILTER } from '@/server/reports/revenue';
import { requireTenantAdmin } from '@/server/tenancy';
import { OffersClient } from './offers-client';

export const metadata = { title: 'Admin · Offers' };
export const dynamic = 'force-dynamic';

export default async function OffersPage() {
  const restaurant = await requireTenantAdmin();

  const branches = await prisma.branch.findMany({
    where: { restaurantId: restaurant.id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, isActive: true }
  });
  const branchIds = branches.map((b) => b.id);

  const categories = await prisma.category.findMany({
    where: { branchId: { in: branchIds } },
    orderBy: [{ branchId: 'asc' }, { sortOrder: 'asc' }],
    select: { id: true, name: true, branchId: true }
  });

  const menuItems = await prisma.menuItem.findMany({
    where: { branchId: { in: branchIds } },
    orderBy: [{ branchId: 'asc' }, { sortOrder: 'asc' }],
    select: {
      id: true,
      name: true,
      branchId: true,
      categoryId: true,
      price: true,
      isAvailable: true
    }
  });

  // Pull all offers scoped to this restaurant (or its branches), including scopes
  // and a redemption count so the table can render "X/Y used" without a follow-up.
  const offers = await (prisma as any).offer.findMany({
    where: {
      OR: [
        { restaurantId: restaurant.id },
        { branchId: { in: branchIds } }
      ]
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    include: {
      appliesToCategories: { select: { categoryId: true } },
      appliesToItems: { select: { menuItemId: true } },
      // The editor saves the hours it was given: left out here, every save would delete them.
      schedules: { select: { dayOfWeek: true, startMin: true, endMin: true } },
      _count: { select: { redemptions: true } }
    }
  });

  // First-of-month boundary so we can show "redemptions this month".
  const monthStart = istStartOfDay(`${istTodayKey().slice(0, 7)}-01`);

  const redemptionsThisMonth = await (prisma as any).offerRedemption.count({
    where: {
      offer: {
        OR: [
          { restaurantId: restaurant.id },
          { branchId: { in: branchIds } }
        ]
      },
      createdAt: { gte: monthStart },
      order: { status: REVENUE_STATUS_FILTER }
    }
  });

  // Top-performer by usedCount for the KPI tile.
  const topPerformer = offers
    .slice()
    .sort((a: any, b: any) => (b.usedCount ?? 0) - (a.usedCount ?? 0))[0] ?? null;

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Offers</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Build, target and track promotions for {restaurant.name}. An order gets either a coupon or offers, whichever saves the customer more. Only offers marked Stackable add up.
        </p>
      </header>
      <OffersClient
        offers={JSON.parse(JSON.stringify(offers))}
        branches={branches}
        categories={categories}
        menuItems={JSON.parse(JSON.stringify(menuItems))}
        restaurantId={restaurant.id}
        kpis={{
          redemptionsThisMonth,
          topPerformerName: topPerformer?.name ?? null,
          topPerformerUsedCount: topPerformer?.usedCount ?? 0
        }}
      />
    </div>
  );
}
