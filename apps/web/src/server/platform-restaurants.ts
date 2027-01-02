/** Restaurants for the platform team: /platform/restaurants and the staff app. */
import { prisma } from '@/server/db';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { restaurantFssaiBlocker } from '@/server/food-license';
import { getReadiness } from '@/server/onboarding';
import { REVENUE_ORDER } from '@/server/reports/revenue';

/** Every restaurant with its state. */
export async function loadPlatformRestaurants({ status = '', q = '', cuisine = '' }: { status?: string; q?: string; cuisine?: string }) {
  const where: any = { id: { not: PLATFORM_RESTAURANT_ID } }; // our own settings row is not a restaurant
  if (['PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED'].includes(status)) where.status = status;
  if (cuisine) where.cuisine = cuisine;
  if (q) {
    where.OR = [
      { name:    { contains: q, mode: 'insensitive' } },
      { tagline: { contains: q, mode: 'insensitive' } },
      { cuisine: { contains: q, mode: 'insensitive' } },
      { slug:    { contains: q, mode: 'insensitive' } }
    ];
  }

  const [rows, statusGroups, cuisines, groupTops] = await Promise.all([
    prisma.restaurant.findMany({
      where,
      // This list goes to the browser: only what the cards show (no PAN, GSTIN or bank digits).
      select: {
        id: true, name: true, status: true, approvedAt: true, deletedAt: true, tagline: true, cuisine: true, logoUrl: true, coverImageUrl: true, commissionPct: true, createdAt: true,
        owner: { select: { name: true, email: true, emailConfirmation: { select: { confirmedAt: true } } } },
        branches: { select: { name: true, isActive: true, fssaiLicenseNumber: true, fssaiExpiresOn: true, fssaiCheckedOn: true } },
        _count: { select: { branches: true, children: true } }
      },
      // sortOrder = curated sequence (super-admin drag-and-drop); status keeps
      // pending/active/etc. groups apart; createdAt is the final tiebreaker.
      orderBy: [{ sortOrder: 'asc' }, { status: 'asc' }, { createdAt: 'desc' }]
    }),
    prisma.restaurant.groupBy({ by: ['status'], where: { id: { not: PLATFORM_RESTAURANT_ID } }, _count: true }),
    prisma.restaurant.findMany({ where: { cuisine: { not: null } }, distinct: ['cuisine'], select: { cuisine: true } }),
    // Group tree: top-level restaurants that actually have children.
    prisma.restaurant.findMany({
      where: { parentId: null, children: { some: {} } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, children: { orderBy: { name: 'asc' }, select: { id: true, name: true, status: true } } }
    })
  ]);

  const counts = { ALL: 0, PENDING: 0, ACTIVE: 0, SUSPENDED: 0, REJECTED: 0 } as Record<string, number>;
  for (const g of statusGroups) { counts[g.status] = g._count; counts.ALL += g._count; }

  // Flagged for anything live or waiting for approval; shown on the card.
  const withFssai = rows.map(({ branches, ...r }) => ({
    ...r,
    pausedBranches: branches.filter((b) => !b.isActive).length,
    // Only signups have a confirmation row; every other account counts as fine.
    ownerEmailUnconfirmed: !!r.owner.email && !!r.owner.emailConfirmation && !r.owner.emailConfirmation.confirmedAt,
    fssaiIssue: r.status === 'ACTIVE' || r.status === 'PENDING' ? restaurantFssaiBlocker(branches, r._count.children > 0) : null
  }));

  return { restaurants: withFssai, counts, cuisines: cuisines.map((c) => c.cuisine!).filter(Boolean), groupTops };
}

/** Money rows of a restaurant's orders. Any of them means it may not be deleted for good. */
export async function moneyRecords(branchIds: string[]) {
  const where = { order: { branchId: { in: branchIds } } };
  const [payments, refunds, cod, walletTxns, loyaltyTxns, bonusLedger] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.refund.count({ where }),
    prisma.codCollection.count({ where }),
    prisma.walletTransaction.count({ where }),
    prisma.loyaltyTransaction.count({ where }),
    prisma.signupBonusLedger.count({ where })
  ]);
  return { payments, refunds, cod, walletTxns, loyaltyTxns, bonusLedger };
}

/** One restaurant as its details panel shows it; null when it does not exist. */
export async function loadRestaurantDetail(id: string) {
  const r = await prisma.restaurant.findUnique({
    where: { id },
    // Only what the restaurants drawer shows: no tax, bank or legal fields.
    select: {
      id: true, slug: true, name: true, tagline: true, cuisine: true, status: true, approvedAt: true, deletedAt: true, rejectedReason: true,
      commissionPct: true, parentId: true,
      // DTO: never ship the owner's passwordHash / TOTP secrets.
      owner: { select: { id: true, name: true, email: true, phone: true, role: true } },
      parent: { select: { id: true, name: true, slug: true } },
      children: { orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true, status: true } },
      branches: {
        select: {
          id: true, name: true, line1: true, city: true, postalCode: true, serviceRadiusKm: true, taxRatePct: true, isActive: true,
          fssaiLicenseNumber: true, fssaiExpiresOn: true, fssaiCheckedOn: true, fssaiLicenseImageUrl: true,
          _count: { select: { menuItems: true, orders: { where: REVENUE_ORDER } } }
        }
      },
      members: { select: { user: { select: { id: true, name: true, email: true, role: true } } } },
      integrations: { select: { provider: true, status: true, lastTestedAt: true } }
    }
  });
  if (!r) return null;

  const branchIds = r.branches.map((b) => b.id);
  const thirty = new Date(Date.now() - 30 * 86_400_000);
  const [orders30dAgg, topItems] = await Promise.all([
    prisma.order.aggregate({
      where: { branchId: { in: branchIds }, placedAt: { gte: thirty }, ...REVENUE_ORDER },
      _sum: { total: true },
      _count: true
    }),
    prisma.orderItem.groupBy({
      by: ['menuItemId'],
      where: {
        menuItemId: { not: null },
        order: { branchId: { in: branchIds }, placedAt: { gte: thirty }, ...REVENUE_ORDER }
      },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 5
    })
  ]);

  const itemIds = topItems.map((t) => t.menuItemId!).filter(Boolean);
  const items = await prisma.menuItem.findMany({ where: { id: { in: itemIds } } });
  const topItemRows = topItems.map((t) => {
    const m = items.find((i) => i.id === t.menuItemId);
    return { id: t.menuItemId!, name: m?.name ?? 'Unknown', soldQty: t._sum.quantity ?? 0, imageUrl: m?.imageUrl, price: Number(m?.price ?? 0) };
  });

  return {
    restaurant: r,
    metrics30d: { gmv: Number(orders30dAgg._sum.total ?? 0), orders: orders30dAgg._count },
    topItems: topItemRows,
    // Shown beside Approve and Go live. The owner's Go live needs them; the main admin may open the restaurant without.
    failingChecks: r.deletedAt || (r.status !== 'PENDING' && r.status !== 'REJECTED') ? [] : (await getReadiness(id)).checks.filter((c) => c.required && !c.ok).map(({ key, label, detail }) => ({ key, label, detail })),
    // Only an archived restaurant offers the permanent delete.
    hasMoneyRecords: !!r.deletedAt && Object.values(await moneyRecords(branchIds)).some((n) => n > 0)
  };
}
