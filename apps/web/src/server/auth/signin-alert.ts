/**
 * Tells the other active super admins (web push) about a super-admin sign-in
 * from an IP or device that account has not used before, and about every
 * break-glass sign-in. Never throws and never delays the sign-in on the push.
 *
 * Call it BEFORE the new session row is written: "seen before" is read from the
 * account's own UserSession history.
 */
import { Role } from '@prisma/client';
import { prisma } from '../db';
import { log } from '../log';

export interface SignInMeta { ipAddress: string | null; userAgent: string | null }

async function seenBefore(userId: string, m: SignInMeta): Promise<{ newIp: boolean; newDevice: boolean }> {
  const seen = (where: { ipAddress: string } | { userAgent: string }) =>
    prisma.userSession.findFirst({ where: { userId, ...where }, select: { id: true } });
  const [ip, ua] = await Promise.all([
    m.ipAddress ? seen({ ipAddress: m.ipAddress }) : null,
    m.userAgent ? seen({ userAgent: m.userAgent }) : null,
  ]);
  return { newIp: !ip, newDevice: !ua };
}

async function pushToOthers(userId: string, title: string, body: string): Promise<void> {
  const others = await prisma.user.findMany({
    where: { role: Role.SUPER_ADMIN, suspendedAt: null, deletedAt: null, id: { not: userId } },
    select: { id: true },
  });
  const { sendWebPush } = await import('../push/webpush');
  await Promise.allSettled(others.map((o) => sendWebPush(o.id, { title, body, url: '/platform/users', tag: `signin-${userId}` })));
}

export async function alertSuperAdminSignIn(
  user: { id: string; role: Role; email: string | null },
  meta: SignInMeta,
  breakGlass: boolean,
): Promise<void> {
  if (!breakGlass && user.role !== Role.SUPER_ADMIN) return;
  // If the history cannot be read, treat the sign-in as new: one alert too many beats a missed one.
  const { newIp, newDevice } = await seenBefore(user.id, meta).catch(() => ({ newIp: true, newDevice: true }));
  if (!breakGlass && !newIp && !newDevice) return;
  const what = breakGlass ? 'Break-glass sign-in' : `Super admin sign-in from a new ${newIp && newDevice ? 'IP and device' : newIp ? 'IP' : 'device'}`;
  void pushToOthers(user.id, what, `${user.email ?? user.id} signed in from ${meta.ipAddress ?? 'an unknown IP'}. If this was not expected, sign them out in Platform users.`)
    .catch((e) => log.error({ err: (e as Error).message, userId: user.id }, 'super-admin sign-in alert failed'));
}
