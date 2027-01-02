/** What runs to bring in more orders, per kind: the website's pages and the staff app's route load it here. */
import { istStartOfDay, istStartOfWeek, istTodayKey } from '@/lib/ist';
import { prisma } from './db';
import { STAFF_BRANCH_ORDER } from './branch-pause';
import { lifecycleBucket } from './happy-hours';
import { REVENUE_STATUS_FILTER } from './reports/revenue';

/** Every branch with its categories and dishes: what an offer can be limited to. */
export async function promotionMenu(restaurantId: string) {
  const branches = await prisma.branch.findMany({ where: { restaurantId }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, isActive: true } });
  const branchId = { in: branches.map((b) => b.id) };
  const [categories, menuItems] = await Promise.all([
    prisma.category.findMany({ where: { branchId }, orderBy: [{ branchId: 'asc' }, { sortOrder: 'asc' }], select: { id: true, name: true, branchId: true } }),
    prisma.menuItem.findMany({
      where: { branchId }, orderBy: [{ branchId: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, name: true, branchId: true, categoryId: true, price: true, isAvailable: true },
    }),
  ]);
  return { branches, categories, menuItems };
}

/** The offers of a restaurant or of its branches, and how they did. */
export async function loadOffers(restaurantId: string, branchIds: string[]) {
  const mine = { OR: [{ restaurantId }, { branchId: { in: branchIds } }] };
  const [offers, redemptionsThisMonth] = await Promise.all([
    prisma.offer.findMany({
      where: mine,
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
      include: {
        appliesToCategories: { select: { categoryId: true } },
        appliesToItems: { select: { menuItemId: true } },
        // The editor saves the hours it was given: left out here, every save would delete them.
        schedules: { select: { dayOfWeek: true, startMin: true, endMin: true } },
        _count: { select: { redemptions: true } },
      },
    }),
    prisma.offerRedemption.count({ where: { offer: mine, createdAt: { gte: istStartOfDay(`${istTodayKey().slice(0, 7)}-01`) }, order: { status: REVENUE_STATUS_FILTER } } }),
  ]);
  const top = [...offers].sort((a, b) => b.usedCount - a.usedCount)[0];
  return { offers, kpis: { redemptionsThisMonth, topPerformerName: top?.name ?? null, topPerformerUsedCount: top?.usedCount ?? 0 } };
}

export async function loadHappyHours(restaurantId: string, now = new Date()) {
  const [rules, saved] = await Promise.all([
    prisma.happyHourRule.findMany({
      where: { restaurantId },
      include: { schedules: true },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    }),
    // placeOrder writes one `happyhour.applied` record per discounted line, with what the customer saved.
    prisma.auditLog.findMany({ where: { action: 'happyhour.applied', restaurantId, createdAt: { gte: istStartOfWeek(now) } }, select: { after: true } }),
  ]);
  const bucketed = rules.map((r) => ({ ...r, lifecycle: lifecycleBucket({ ...r, fixedPrice: null, amountOff: null, minPrice: null }, now) }));
  const count = (b: string) => bucketed.filter((r) => r.lifecycle === b).length;
  return {
    rules: bucketed,
    counts: { active: count('active'), upcoming: count('upcoming'), expired: count('expired') },
    savingsThisWeek: saved.reduce((sum, l) => sum + (Number((l.after as { totalSaved?: unknown } | null)?.totalSaved) || 0), 0),
  };
}

/** Every combo of the restaurant by name, for a happy hour on one of them. */
export const comboNames = (restaurantId: string) =>
  prisma.combo.findMany({ where: { branch: { restaurantId } }, orderBy: [{ branchId: 'asc' }, { sortOrder: 'asc' }], select: { id: true, name: true, branchId: true, price: true } });

/** Combos belong to one branch: the first active one, like the rest of the staff pages. Null when there is no branch. */
export async function loadCombos(restaurantId: string) {
  const branch = await prisma.branch.findFirst({ where: { restaurantId }, orderBy: STAFF_BRANCH_ORDER });
  if (!branch) return null;
  const combos = await prisma.combo.findMany({
    where: { branchId: branch.id },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    include: { items: { include: { menuItem: { select: { id: true, name: true, price: true, isAvailable: true, imageUrl: true } } } } },
  });
  return { branchId: branch.id, combos };
}

/** Free gifts belong to the oldest branch, as the routes that save them expect. Null when there is no branch. */
export async function loadFreebies(restaurantId: string) {
  const branch = await prisma.branch.findFirst({ where: { restaurantId }, orderBy: { createdAt: 'asc' } });
  if (!branch) return null;
  const rules = await prisma.freebieRule.findMany({
    where: { branchId: branch.id },
    include: { menuItem: { select: { name: true } } },
    orderBy: [{ sortOrder: 'asc' }, { minOrderAmount: 'asc' }],
  });
  return { branchId: branch.id, rules };
}

export const loadCrossSells = (restaurantId: string) =>
  prisma.crossSell.findMany({ where: { parentItem: { branch: { restaurantId } } }, orderBy: [{ parentItemId: 'asc' }, { sortOrder: 'asc' }] });

/** How many of the other kinds run now: coupons, campaigns and challenges have pages of their own. */
export async function otherPromotionsNow(restaurantId: string, branchIds: string[], now = new Date()) {
  const open = { OR: [{ validTo: null }, { validTo: { gt: now } }] };
  const [coupons, campaigns, challenges] = await Promise.all([
    prisma.coupon.count({ where: { branchId: { in: branchIds }, isActive: true, validFrom: { lte: now }, ...open } }),
    prisma.couponCampaign.count({ where: { restaurantId, status: 'ACTIVE', validFrom: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } }),
    prisma.challenge.count({ where: { restaurantId, isActive: true, validFrom: { lte: now }, ...open } }),
  ]);
  return { coupons, campaigns, challenges };
}
