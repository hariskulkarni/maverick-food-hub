/**
 * A restaurant's own staff list: change a role, remove access.
 * Removing or demoting signs the person out everywhere, because their role is
 * also carried in the session.
 */
import { Role } from '@prisma/client';
import { prisma } from './db';
import { revokeAllSessions } from './platform-user-admin';

export type TeamResult = { ok: true; before: Role } | { ok: false; status: number; error: string };
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const fail = (status: number, error: string): TeamResult => ({ ok: false, status, error });

/**
 * `role: null` removes access. Managers may manage kitchen staff; only the owner
 * (or the owner of the parent restaurant) may demote or remove a manager.
 */
export async function updateStaffAccess(restaurantId: string, actorId: string, userId: string, role: 'ADMIN' | 'KITCHEN' | null): Promise<TeamResult> {
  const member = await prisma.restaurantUser.findUnique({
    where: { restaurantId_userId: { restaurantId, userId } },
    select: { role: true, user: { select: { role: true } }, restaurant: { select: { ownerUserId: true, parent: { select: { ownerUserId: true } } } } },
  });
  if (!member) return fail(404, 'This person is not on your team.');
  const { ownerUserId, parent } = member.restaurant;
  if (userId === ownerUserId) return fail(403, 'The owner cannot be changed or removed here.');
  if (userId === actorId) return fail(403, 'You cannot change your own access.');
  if (member.role === Role.ADMIN && actorId !== ownerUserId && actorId !== parent?.ownerUserId) {
    return fail(403, 'Only the owner can change or remove a manager.');
  }
  if (role === member.role) return { ok: true, before: member.role };

  await prisma.$transaction(async (tx) => {
    if (role) {
      await tx.restaurantUser.update({ where: { restaurantId_userId: { restaurantId, userId } }, data: { role } });
      await tx.branchUser.updateMany({ where: { userId, branch: { restaurantId } }, data: { role } });
    } else {
      await tx.restaurantUser.delete({ where: { restaurantId_userId: { restaurantId, userId } } });
      await tx.branchUser.deleteMany({ where: { userId, branch: { restaurantId } } });
    }
    if (member.user.role === Role.ADMIN || member.user.role === Role.KITCHEN) await syncAccountRole(tx, userId);
    await revokeAllSessions(tx, userId, role ? 'staff_role_changed' : 'staff_access_removed');
  });
  return { ok: true, before: member.role };
}

/**
 * Gives access back to somebody who was removed from this same restaurant, with a new password. False for every other
 * account: one that works elsewhere, owns a restaurant, is closed or suspended, or was last removed by another restaurant.
 */
export async function restoreStaffAccess(restaurantId: string, userId: string, to: { name: string; role: 'ADMIN' | 'KITCHEN'; branchId?: string; passwordHash: string }): Promise<boolean> {
  const removal = await prisma.auditLog.findFirst({
    where: { entityType: 'User', entityId: userId, action: 'user.role.change', after: { path: ['accessRemoved'], equals: true } },
    orderBy: { createdAt: 'desc' },
    select: { restaurantId: true },
  });
  if (removal?.restaurantId !== restaurantId) return false;
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({
      where: {
        id: userId, role: Role.KITCHEN, deletedAt: null, suspendedAt: null,
        restaurantMemberships: { none: {} }, branchMemberships: { none: {} }, ownedRestaurants: { none: {} },
      },
      data: { name: to.name, role: to.role, passwordHash: to.passwordHash, mustChangePassword: true },
    });
    if (!count) return false;
    await tx.restaurantUser.create({ data: { restaurantId, userId, role: to.role } });
    if (to.branchId && to.role === Role.KITCHEN) await tx.branchUser.create({ data: { branchId: to.branchId, userId, role: to.role } });
    await revokeAllSessions(tx, userId, 'staff_access_restored');
    return true;
  });
}

/** The account role decides which console opens, so it follows the memberships that are left. */
async function syncAccountRole(tx: Tx, userId: string) {
  const [asAdmin, owned] = await Promise.all([
    tx.restaurantUser.count({ where: { userId, role: Role.ADMIN } }),
    tx.restaurant.count({ where: { ownerUserId: userId } }),
  ]);
  await tx.user.update({ where: { id: userId }, data: { role: asAdmin + owned > 0 ? Role.ADMIN : Role.KITCHEN } });
}
