/** Every order of every restaurant, filtered: /platform/orders and the staff app. */
import { FulfillmentType, OrderStatus, PaymentMethod } from '@prisma/client';
import { addDaysToKey, isDayKey, istEndOfDay, istStartOfDay, istTodayKey } from '@/lib/ist';
import { CANCELLED_STATUSES } from '@/lib/order-actions';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { prisma } from '@/server/db';
import { enumParam } from '@/server/http/validate';
import { REVENUE_ORDER } from '@/server/reports/revenue';

/** The longest list one answer holds. */
export const MAX_ORDERS = 300;

export interface OrderQuery { status?: string; q?: string; payment?: string; restaurantId?: string; period?: string; /** `today`, `yesterday` or a day as 2027-01-31; wins over `period`. */ day?: string; type?: string }

export async function loadPlatformOrders(sp: OrderQuery, take = MAX_ORDERS) {
  const status = sp.status === 'CANCELLED' ? sp.status : enumParam(OrderStatus, sp.status) ?? '';
  const payment = enumParam(PaymentMethod, sp.payment) ?? '';
  const type = enumParam(FulfillmentType, sp.type);
  const restaurantId = sp.restaurantId || '';
  const q = sp.q || '';
  const period = sp.period || '30d';
  const dayKey = sp.day === 'today' ? istTodayKey() : sp.day === 'yesterday' ? addDaysToKey(istTodayKey(), -1) : sp.day && isDayKey(sp.day) ? sp.day : null;

  const since =
    period === '7d'  ? new Date(Date.now() - 7 * 86_400_000)
  : period === '30d' ? new Date(Date.now() - 30 * 86_400_000)
  : period === '90d' ? new Date(Date.now() - 90 * 86_400_000)
  : null;

  const where: any = {};
  if (type) where.fulfillmentType = type;
  if (status) where.status = status === 'CANCELLED' ? { in: [...CANCELLED_STATUSES] } : status;
  if (payment) where.paymentMethod = payment;
  if (since) where.placedAt = { gte: since };
  if (dayKey) where.placedAt = { gte: istStartOfDay(dayKey), lte: istEndOfDay(dayKey) };
  if (restaurantId) where.branch = { restaurantId };
  if (q) {
    where.OR = [
      { code: { contains: q, mode: 'insensitive' } },
      { customer: { phone: { contains: q } } },
      { customer: { name:  { contains: q, mode: 'insensitive' } } }
    ];
  }

  const today = istStartOfDay();
  const yesterday = new Date(today.getTime() - 86_400_000);

  const [orders, totalMatching, restaurants, paidAgg, todayAgg, yesterdayAgg, slaAgg] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { placedAt: 'desc' },
      take,
      // This list goes to the browser: no delivery or pickup codes, no rider push token.
      select: {
        id: true, code: true, status: true, paymentMethod: true, fulfillmentType: true, total: true, placedAt: true,
        customer: { select: { name: true, phone: true } },
        branch: { select: { name: true, restaurant: { select: { name: true } } } },
        assignment: { select: { status: true, rider: { select: { user: { select: { name: true } } } } } },
        payments: { select: { status: true, method: true } }
      }
    }),
    prisma.order.count({ where }),
    prisma.restaurant.findMany({ where: { id: { not: PLATFORM_RESTAURANT_ID } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.order.aggregate({ where: { AND: [where, REVENUE_ORDER] }, _sum: { total: true }, _count: true }),
    prisma.order.aggregate({ where: { ...REVENUE_ORDER, placedAt: { gte: today } }, _sum: { total: true }, _count: true }),
    prisma.order.aggregate({ where: { ...REVENUE_ORDER, placedAt: { gte: yesterday, lt: today } }, _sum: { total: true }, _count: true }),
    // Avg fulfillment time over the matching window for delivered orders
    prisma.order.findMany({
      where: { ...where, isTest: false, status: 'DELIVERED', placedAt: { not: undefined }, deliveredAt: { not: null } },
      select: { placedAt: true, scheduledFor: true, deliveredAt: true },
      take: 500
    })
  ]);

  const todayGmv = Number(todayAgg._sum.total ?? 0);
  const yGmv     = Number(yesterdayAgg._sum.total ?? 0);
  const gmvDelta = yGmv === 0 ? (todayGmv > 0 ? 100 : 0) : ((todayGmv - yGmv) / yGmv) * 100;
  const matchingGmv = Number(paidAgg._sum.total ?? 0);
  const avgOrderValue = paidAgg._count > 0 ? Math.round(matchingGmv / paidAgg._count) : 0;
  const avgFulfillMin = slaAgg.length === 0 ? 0
    : Math.round(slaAgg.reduce((s, o) => s + ((+o.deliveredAt!) - (+(o.scheduledFor ?? o.placedAt))) / 60_000, 0) / slaAgg.length);

  return { orders, totalMatching, restaurants, matchingGmv, avgOrderValue, avgFulfillMin, todayGmv, gmvDelta, filters: { status, payment, restaurantId, q, period } };
}
