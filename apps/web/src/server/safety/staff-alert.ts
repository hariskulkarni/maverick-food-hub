/**
 * Web-push alerts to staff (platform team, or one branch's restaurant team).
 *
 * Every attempt is journalled per person in NotificationLog as SENT or FAILED,
 * and callers get the true counts back. "sent" means a push service accepted
 * the message for at least one of that person's devices; it does not mean
 * anybody read it.
 */
import { Role } from '@prisma/client';
import { prisma } from '../db';
import { kitchenBranches, kitchenKey } from '../kitchen-branches';
import { log } from '../log';
import { ROLE_CAPABILITIES } from '../permissions';
import { sendWebPush, type PushPayload } from '../push/webpush';

export interface StaffPushResult {
  /** People we tried to reach. */
  targets: number;
  /** People for whom a push service accepted the alert. */
  sent: number;
}

const PLATFORM_OPS_ROLES = (Object.keys(ROLE_CAPABILITIES) as Role[]).filter((r) => ROLE_CAPABILITIES[r].has('riders:write'));

/** Active platform staff who may act on rider safety. */
export function platformOpsUsers() {
  return prisma.user.findMany({
    where: { role: { in: PLATFORM_OPS_ROLES }, suspendedAt: null, deletedAt: null },
    select: { id: true, email: true, phone: true },
  });
}

/** Owner, restaurant team and branch team of one branch. */
export async function branchStaffUserIds(branchId: string): Promise<string[]> {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: {
      restaurant: { select: { id: true, ownerUserId: true, members: { select: { userId: true } } } },
      members: { select: { userId: true } },
    },
  });
  if (!branch) return [];
  const team = branch.restaurant.members.map((u) => u.userId);
  const limits = await kitchenBranches(team, [branch.restaurant.id]);
  const here = team.filter((id) => limits.get(kitchenKey(id, branch.restaurant.id))?.includes(branchId) ?? true);
  return [...new Set([branch.restaurant.ownerUserId, ...here, ...branch.members.map((u) => u.userId)])];
}

/** Push to all platform staff. Never throws; do not await it in a request, a push service can be slow. */
export async function pushToPlatformOps(payload: PushPayload, template: string): Promise<StaffPushResult> {
  try {
    return await pushToStaff((await platformOpsUsers()).map((u) => u.id), payload, template);
  } catch (e) {
    log.error({ err: (e as Error).message, template }, 'platform staff alert failed');
    return { targets: 0, sent: 0 };
  }
}

/** Push to each user and journal the outcome (`restaurantId` lets that restaurant see it). Never throws. */
export async function pushToStaff(userIds: string[], payload: PushPayload, template: string, restaurantId: string | null = null): Promise<StaffPushResult> {
  const results = await Promise.all(
    userIds.map(async (userId) => {
      let sent = 0;
      let error = 'No device accepted the push (notifications off, or web push not configured)';
      try {
        sent = (await sendWebPush(userId, payload)).sent;
      } catch (e) {
        error = (e as Error).message;
      }
      await prisma.notificationLog
        .create({
          data: {
            userId,
            channel: 'PUSH',
            to: 'web-push',
            subject: payload.title,
            body: payload.body,
            template,
            restaurantId,
            status: sent > 0 ? 'SENT' : 'FAILED',
            sentAt: sent > 0 ? new Date() : null,
            error: sent > 0 ? null : error,
          },
        })
        .catch((e) => log.error({ err: (e as Error).message, template }, 'staff push journal failed'));
      return sent > 0;
    }),
  );
  return { targets: userIds.length, sent: results.filter(Boolean).length };
}
