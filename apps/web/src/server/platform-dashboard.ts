/** The numbers of the platform dashboard: /platform and the home screen of the staff app. */
import { istStartOfDay } from '@/lib/ist';
import { isCancelledStatus } from '@/lib/order-actions';
import { ACTIVE_RIDER, ONLINE_RIDER } from '@/server/active-rider';
import { prisma } from '@/server/db';
import { EXISTING_ACCOUNT } from '@/server/erase-customer';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { can } from '@/server/permissions';
import { REVENUE_ORDER } from '@/server/reports/revenue';

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

/** Only what `role` may see: money and customer names need ops:read, riders need riders:read. */
export async function loadPlatformDashboard(role: string) {
  // Same rule as /platform/orders: customer names and phones need ops:read.
  const canSeeOrders = can(role, 'ops:read');
  // Money totals: the same people who may open single orders, not Developer, QA or Guest.
  const canSeeMoney = canSeeOrders;
  const canSeeRiders = can(role, 'riders:read');
  const now = new Date();
  const today = istStartOfDay(now);
  const yesterday = istStartOfDay(daysAgo(1));
  const sevenDaysAgo = istStartOfDay(daysAgo(7));
  const fourteenDaysAgo = istStartOfDay(daysAgo(14));
  const thirtyDaysAgo = istStartOfDay(daysAgo(30));

  const REAL = { id: { not: PLATFORM_RESTAURANT_ID } }; // our own settings row is not a restaurant

  const [
    restaurants, pendingRestaurants, suspendedRestaurants,
    totalOrders,
    paidAggLifetime,
    paidAggThisWeek, paidAggLastWeek,
    ordersThisWeek, ordersLastWeek,
    customersThisWeek, customersLastWeek,
    ridersOnline, totalRiders, ridersWithPendingApp,
    totalCustomers,
    latestOrders,
    last30Orders,
    topRestaurants30d,
    topRiders30d,
    statusMix
  ] = await Promise.all([
    prisma.restaurant.count({ where: REAL }),
    prisma.restaurant.count({ where: { ...REAL, status: 'PENDING', approvedAt: null } }),
    prisma.restaurant.count({ where: { ...REAL, status: 'SUSPENDED' } }),
    prisma.order.count({ where: REVENUE_ORDER }),
    !canSeeMoney ? null : prisma.order.aggregate({ _sum: { total: true }, where: REVENUE_ORDER }),
    !canSeeMoney ? null : prisma.order.aggregate({ _sum: { total: true }, _count: true, where: { ...REVENUE_ORDER, placedAt: { gte: sevenDaysAgo } } }),
    !canSeeMoney ? null : prisma.order.aggregate({ _sum: { total: true }, _count: true, where: { ...REVENUE_ORDER, placedAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
    prisma.order.count({ where: { ...REVENUE_ORDER, placedAt: { gte: sevenDaysAgo } } }),
    prisma.order.count({ where: { ...REVENUE_ORDER, placedAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
    prisma.user.count({ where: { ...EXISTING_ACCOUNT, role: 'CUSTOMER', createdAt: { gte: sevenDaysAgo } } }),
    prisma.user.count({ where: { ...EXISTING_ACCOUNT, role: 'CUSTOMER', createdAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
    prisma.riderProfile.count({ where: ONLINE_RIDER }),
    prisma.riderProfile.count({ where: ACTIVE_RIDER }),
    prisma.riderApplication.count({ where: { status: 'PENDING' } }),
    prisma.user.count({ where: { ...EXISTING_ACCOUNT, role: 'CUSTOMER' } }),
    !canSeeOrders ? [] : prisma.order.findMany({
      orderBy: { placedAt: 'desc' },
      take: 12,
      include: { customer: { select: { name: true, phone: true } }, branch: { include: { restaurant: { select: { name: true, logoUrl: true } } } } }
    }),
    // 30-day window grouped per-day for sparkline. Pulling raw rows is cheap at our volumes.
    prisma.order.findMany({
      where: { ...REVENUE_ORDER, placedAt: { gte: thirtyDaysAgo } },
      select: { placedAt: true, total: canSeeMoney }
    }),
    prisma.order.groupBy({
      by: ['branchId'],
      where: { ...REVENUE_ORDER, placedAt: { gte: thirtyDaysAgo } },
      _sum: { total: true },
      _count: true,
      orderBy: { _sum: { total: 'desc' } },
      take: 5
    }),
    prisma.riderAssignment.groupBy({
      by: ['riderId'],
      where: { status: 'DELIVERED', deliveredAt: { gte: thirtyDaysAgo }, order: { isTest: false } },
      _sum: { earningsAmt: true, tipAmt: true },
      _count: true,
      orderBy: { _sum: { earningsAmt: 'desc' } },
      take: 5
    }),
    prisma.order.groupBy({
      by: ['status'],
      where: { isTest: false, placedAt: { gte: thirtyDaysAgo } },
      _count: true
    })
  ]);

  // ── Derive: daily GMV/orders for last 30 days
  const firstDay = istStartOfDay(daysAgo(29)); // 30 India days, today included
  const dailyGmv: number[] = Array.from({ length: 30 }, () => 0);
  const dailyOrders: number[] = Array.from({ length: 30 }, () => 0);
  for (const o of last30Orders) {
    const dayIdx = Math.floor((+o.placedAt - +firstDay) / 86_400_000);
    if (dayIdx < 0 || dayIdx > 29) continue;
    dailyGmv[dayIdx] += Number(o.total ?? 0);
    dailyOrders[dayIdx] += 1;
  }

  // ── Top restaurants — hydrate names/logos
  const branchIds = topRestaurants30d.map((r) => r.branchId);
  const branches = await prisma.branch.findMany({
    where: { id: { in: branchIds } },
    include: { restaurant: { select: { name: true, logoUrl: true, slug: true } } }
  });
  const topRestaurantRows = topRestaurants30d.map((r) => {
    const b = branches.find((x) => x.id === r.branchId);
    return {
      branchId: r.branchId,
      restaurantName: b?.restaurant.name ?? 'Unknown',
      restaurantSlug: b?.restaurant.slug,
      logoUrl: b?.restaurant.logoUrl,
      gmv: canSeeMoney ? Number(r._sum.total ?? 0) : null,
      orders: r._count
    };
  });

  // ── Top riders — hydrate names
  const riderIds = topRiders30d.map((r) => r.riderId);
  const riderProfiles = await prisma.riderProfile.findMany({
    where: { id: { in: riderIds } },
    include: { user: { select: { name: true, phone: true } } }
  });
  const topRiderRows = topRiders30d.map((r) => {
    const p = riderProfiles.find((x) => x.id === r.riderId);
    return {
      riderId: r.riderId,
      name: p?.user?.name ?? p?.user?.phone ?? 'Unknown',
      earnings: Number(r._sum.earningsAmt ?? 0) - Number(r._sum.tipAmt ?? 0), // old tips were never charged
      trips: r._count
    };
  });

  // ── Status mix
  const statusOrder = ['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REFUNDED'];
  const byStatus = new Map(statusOrder.map((s) => [s, 0]));
  for (const m of statusMix) {
    const s = isCancelledStatus(m.status) ? 'CANCELLED' : m.status;
    byStatus.set(s, (byStatus.get(s) ?? 0) + m._count);
  }
  const statusCounts = [...byStatus].map(([status, count]) => ({ status, count }));
  const totalStatus = statusCounts.reduce((s, x) => s + x.count, 0);

  // ── Deltas vs last week
  const gmvThis = Number(paidAggThisWeek?._sum.total ?? 0);
  const gmvLast = Number(paidAggLastWeek?._sum.total ?? 0);
  const gmvDelta = gmvLast === 0 ? (gmvThis > 0 ? 100 : 0) : ((gmvThis - gmvLast) / gmvLast) * 100;
  const ordersDelta = ordersLastWeek === 0 ? (ordersThisWeek > 0 ? 100 : 0) : ((ordersThisWeek - ordersLastWeek) / ordersLastWeek) * 100;
  const customersDelta = customersLastWeek === 0 ? (customersThisWeek > 0 ? 100 : 0) : ((customersThisWeek - customersLastWeek) / customersLastWeek) * 100;

  return {
    now, canSeeOrders, canSeeMoney, canSeeRiders,
    restaurants, pendingRestaurants, suspendedRestaurants, totalOrders, totalCustomers,
    gmvLifetime: canSeeMoney ? Number(paidAggLifetime?._sum.total ?? 0) : null,
    gmvThis: canSeeMoney ? gmvThis : null, gmvDelta: canSeeMoney ? gmvDelta : null,
    ordersThisWeek, ordersDelta, customersThisWeek, customersDelta,
    ridersOnline, totalRiders, ridersWithPendingApp: canSeeRiders ? ridersWithPendingApp : 0,
    dailyGmv: canSeeMoney ? dailyGmv : null, dailyOrders,
    statusCounts, totalStatus, topRestaurantRows, topRiderRows: canSeeRiders ? topRiderRows : [], latestOrders
  };
}
