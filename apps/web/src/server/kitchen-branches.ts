import { Role } from '@prisma/client';
import { prisma } from './db';

export const kitchenKey = (userId: string, restaurantId: string) => `${userId} ${restaurantId}`;

/**
 * Kitchen logins that were made for some branches of a restaurant only, by `kitchenKey`. A login that is
 * not in the map works for all branches: also one made while the restaurant had a single branch, because
 * nobody chose a branch for it and orders of a later branch must not go unseen.
 */
export async function kitchenBranches(userIds: string[], restaurantIds: string[]): Promise<Map<string, string[]>> {
  const limits = new Map<string, string[]>();
  if (userIds.length === 0 || restaurantIds.length === 0) return limits;
  const rows = await prisma.branchUser.findMany({
    where: { userId: { in: userIds }, role: Role.KITCHEN, branch: { restaurantId: { in: restaurantIds } } },
    select: {
      userId: true, branchId: true, createdAt: true,
      branch: { select: { restaurantId: true, restaurant: { select: { branches: { select: { id: true, createdAt: true } } } } } },
    },
  });
  for (const r of rows) {
    const chosen = r.branch.restaurant.branches.some((b) => b.id !== r.branchId && b.createdAt < r.createdAt);
    const key = kitchenKey(r.userId, r.branch.restaurantId);
    if (chosen) limits.set(key, [...(limits.get(key) ?? []), r.branchId]);
  }
  return limits;
}
