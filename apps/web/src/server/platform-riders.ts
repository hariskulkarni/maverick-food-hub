/** The riders of the platform (/platform/riders and the staff app): the directory, the applications and one rider. */
import { AssignmentStatus } from '@prisma/client';
import { istStartOfDay } from '@/lib/ist';
import { RATING_COUNT, earnedRating, isActiveRider, isPausedRider } from './active-rider';
import { prisma } from './db';
import { riderKycGate } from './rider-kyc-gate';
import { requiredGapsForUsers } from './training/service';

/** Every rider, with whether they count as active and which required training is missing (no current certificate). */
export async function loadRiderDirectory() {
  const riders = await prisma.riderProfile.findMany({
    // This list goes to the browser: only the columns RidersExplorer shows, never a whole User row.
    select: {
      id: true, vehicleType: true, vehicleNumber: true, isOnline: true, currentLat: true, currentLng: true, currentLoad: true,
      rating: true, totalDeliveries: true, totalEarnings: true, totalTips: true, approvedAt: true, _count: RATING_COUNT,
      user: { select: { id: true, name: true, phone: true, createdAt: true, suspendedAt: true, deletedAt: true, isTestAccount: true } },
      branch: { select: { name: true } }
    },
    orderBy: [{ isOnline: 'desc' }, { totalDeliveries: 'desc' }]
  });
  const gaps = await requiredGapsForUsers(riders.map((r) => ({ id: r.user.id, since: r.user.createdAt })), 'RIDER');
  return riders.map((r) => {
    const g = gaps.get(r.user.id) ?? [];
    return { ...r, active: isActiveRider(r), rating: earnedRating(r), training: { missing: g.length, overdue: g.filter((x) => x.overdue).length, titles: g.map((x) => x.title) } };
  });
}

/** People who asked to ride and wait for an answer, newest first. */
export const loadRiderApplications = () =>
  prisma.riderApplication.findMany({
    where: { status: 'PENDING' },
    include: { restaurant: { select: { name: true } } },
    orderBy: { createdAt: 'desc' }
  });

const DOCUMENTS = { select: { type: true, status: true, expiresOn: true }, orderBy: { type: 'asc' } } as const;

/**
 * One rider for the staff app. No position: the live map has that, and only for a rider on duty. As on the website,
 * papers, work history and the reason of a pause are for super admins; others get what the list shows.
 */
export async function loadRiderForStaff(id: string, superAdmin: boolean) {
  const r = await prisma.riderProfile.findUnique({
    where: { id },
    select: {
      id: true, vehicleType: true, vehicleNumber: true, isOnline: true, currentLoad: true, rating: true, totalDeliveries: true, approvedAt: true, pausedAt: true,
      _count: RATING_COUNT,
      user: { select: { id: true, name: true, phone: true, suspendedAt: true, suspendedReason: true, deletedAt: true, isTestAccount: true } },
      branch: { select: { name: true } },
      ...(superAdmin ? { kycDocuments: DOCUMENTS } : {})
    }
  });
  if (!r) return null;
  const more = superAdmin ? await riderWork(id) : null;
  const { user, pausedAt, _count, ...rest } = r;
  const { suspendedReason, ...account } = user;
  return {
    ...rest,
    rating: earnedRating({ rating: r.rating, _count }),
    active: isActiveRider(r),
    user: account,
    paused: isPausedRider({ suspendedAt: user.suspendedAt, riderProfile: { pausedAt } }),
    ...(more ? { suspendedReason, ...more } : {})
  };
}

async function riderWork(riderId: string) {
  const [gate, deliveredToday, recent] = await Promise.all([
    riderKycGate(riderId),
    prisma.riderAssignment.count({ where: { riderId, status: AssignmentStatus.DELIVERED, deliveredAt: { gte: istStartOfDay() } } }),
    prisma.riderAssignment.findMany({
      where: { riderId },
      orderBy: { assignedAt: 'desc' },
      take: 12,
      select: { id: true, status: true, assignedAt: true, order: { select: { code: true, branch: { select: { restaurant: { select: { name: true } } } } } } }
    })
  ]);
  return {
    documentsOk: gate.blockingTypes.length === 0,
    deliveredToday,
    recent: recent.map((a) => ({ id: a.id, status: a.status, assignedAt: a.assignedAt, code: a.order.code, restaurantName: a.order.branch.restaurant.name }))
  };
}
