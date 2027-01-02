/** The headline figures of a restaurant's dashboard, for the website and the staff app. */
import { prisma } from './db';
import { bestSellers, customerInsights, dashboardKpis, paymentMixToday, peakHours, salesSeries } from './analytics';
import type { GroupReport } from './group-scope';
import { getOnboardingState } from './onboarding';
import { childBreakdownToday, groupKpis, groupPaymentMixToday, groupSalesSeries, type ChildBreakdownRow } from '@/app/admin/reports/_group-metrics';

/** `branchId` narrows a restaurant's own figures to one of its branches; the caller checks that it is one. */
export async function dashboardNumbers(report: GroupReport, branchId?: string) {
  const ids = branchId ? [branchId] : report.branchIds;
  const rollup = report.rollup && !branchId;
  const [kpi, sales, ci, breakdown] = await Promise.all([
    rollup ? groupKpis(ids) : dashboardKpis(ids),
    rollup ? groupSalesSeries(ids, 14) : salesSeries(ids, 14),
    customerInsights(ids),
    rollup ? childBreakdownToday(report.ctx) : Promise.resolve([] as ChildBreakdownRow[]),
  ]);
  return { kpi, sales, ci, breakdown };
}

/** The lower half of the dashboard. Menu changes belong to the restaurant, so a branch does not narrow them. */
export async function dashboardDetails(report: GroupReport, restaurantId: string, branchId?: string) {
  const ids = branchId ? [branchId] : report.branchIds;
  const [sellers, peak, mix, recentActivity] = await Promise.all([
    bestSellers(ids, 6),
    peakHours(ids),
    report.rollup && !branchId ? groupPaymentMixToday(ids) : paymentMixToday(ids),
    prisma.auditLog.findMany({
      where: {
        restaurantId: { in: report.rollup ? report.ctx.restaurantIds : [restaurantId] },
        OR: [{ action: { startsWith: 'menu.' } }, { action: { startsWith: 'integration.' } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
  ]);
  return { sellers, peak, mix, recentActivity };
}

/** Setup progress. A restaurant that took orders before the setup guide existed never sees the checklist. */
export async function dashboardSetup(restaurantId: string) {
  const [onboarding, anyOrder] = await Promise.all([
    getOnboardingState(restaurantId),
    prisma.order.findFirst({ where: { branch: { restaurantId } }, select: { id: true } }),
  ]);
  return { onboarding, anyOrder: !!anyOrder, showChecklist: onboarding.progress.started || !anyOrder };
}

/** Food past its ready time and still being made: "Was due …" on the orders board (isCooking in lib/prep-time). */
export const lateOrders = (branchIds: string[], now = new Date()) =>
  prisma.order.count({
    where: { branchId: { in: branchIds }, estimatedReadyAt: { lte: now }, OR: [{ status: 'PREPARING' }, { status: 'ACCEPTED', scheduledFor: null }] },
  });

/** Branches that checkout refuses delivery for: not on the map and without a delivery zone. */
export const branchesWithoutDelivery = (restaurantId: string) =>
  prisma.branch.findMany({
    where: { restaurantId, OR: [{ latitude: null }, { longitude: null }, { latitude: 0, longitude: 0 }], deliveryZones: { none: { isActive: true } } },
    select: { id: true, name: true },
  });
