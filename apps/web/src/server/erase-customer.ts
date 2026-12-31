import type { Prisma } from '@prisma/client';
import { eraseBugReports } from './bug-reports';
import { ACCOUNT_DELETED_REASON, orderedPhoneHash, rememberOrderedPhone } from './offers';

/**
 * Takes the personal data off a customer account. Orders stay, as tax law requires, under "Deleted account".
 * The caller checks the role and that no order is in progress.
 *
 * asNew: the phone keeps no history, so whoever registers with it next gets first-order offers again.
 * Otherwise a keyed hash of it is kept, never the phone.
 */
export async function eraseCustomer(tx: Prisma.TransactionClient, userId: string, { asNew = false } = {}): Promise<void> {
  // Lock first: an order being placed right now is then either counted below or sees the account gone.
  const [me] = await tx.$queryRaw<{ phone: string | null }[]>`SELECT "phone" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
  const phone = me?.phone ?? null;
  if (asNew) {
    await tx.signupBonusGrant.updateMany({ where: { userId }, data: { phoneSnapshot: null } });
    await tx.challengeReward.updateMany({ where: { userId }, data: { phoneSnapshot: null } });
  } else if (phone) {
    await rememberOrderedPhone(tx, userId, phone);
    const bonus = await tx.signupBonusGrant.findUnique({ where: { userId }, select: { phoneSnapshot: true } });
    if (bonus) await tx.signupBonusGrant.update({ where: { userId }, data: { phoneSnapshot: orderedPhoneHash(bonus.phoneSnapshot ?? phone) } });
    const rewards = await tx.challengeReward.findMany({ where: { userId, phoneSnapshot: { not: null } }, select: { id: true, phoneSnapshot: true } });
    for (const r of rewards) await tx.challengeReward.update({ where: { id: r.id }, data: { phoneSnapshot: orderedPhoneHash(r.phoneSnapshot!) } });
  }
  await tx.phoneOrder.updateMany({ where: { order: { customerId: userId } }, data: { callerName: 'Deleted account' } });
  await eraseBugReports(tx, userId);
  await tx.address.deleteMany({ where: { userId } });
  await tx.webPushSubscription.deleteMany({ where: { userId } });
  await tx.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'account_deleted' } });
  await tx.user.update({
    where: { id: userId },
    data: {
      name: 'Deleted account',
      email: null,
      phone: null,
      avatarUrl: null,
      passwordHash: null,
      currentSessionId: null,
      suspendedReason: ACCOUNT_DELETED_REASON,
    },
  });
}
