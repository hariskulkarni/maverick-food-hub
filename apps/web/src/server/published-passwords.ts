import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { Role } from '@prisma/client';
import { prisma } from './db';
import { audit } from './audit';
import { passwordMatches } from './auth/password';
import { revokeAllSessions } from './platform-user-admin';

/**
 * Finds accounts whose current password is one of `published`. With `apply` each gets a random password
 * nobody knows and is signed out everywhere; a super admin (or the emailed link) then sets a new one.
 * Not just "must change password": that step asks for no authenticator, so anyone who knows the old
 * password could finish it. The last active super admin is left alone, or nobody could let people back in.
 */
export async function resetPublishedPasswords(published: string[], apply: boolean) {
  const users = await prisma.user.findMany({
    where: { passwordHash: { not: null }, deletedAt: null },
    select: { id: true, role: true, passwordHash: true, suspendedAt: true },
  });
  const found: typeof users = [];
  for (const u of users) {
    for (const p of published) if (await passwordMatches(u.passwordHash, p)) { found.push(u); break; }
  }
  const active = (u: (typeof users)[number]) => u.role === Role.SUPER_ADMIN && !u.suspendedAt;
  const superAdminsLeft = users.filter((u) => active(u) && !found.includes(u)).length;
  const kept = superAdminsLeft ? [] : found.filter(active);
  const reset = found.filter((u) => !kept.includes(u));
  for (const u of apply ? reset : []) {
    const passwordHash = await argon2.hash(randomBytes(32).toString('base64url'));
    const changed = await prisma.$transaction(async (tx) => {
      // Only while it is still the old password: the person may have changed it meanwhile.
      const r = await tx.user.updateMany({ where: { id: u.id, passwordHash: u.passwordHash }, data: { passwordHash, mustChangePassword: true } });
      if (r.count) await revokeAllSessions(tx, u.id, 'published_password');
      return r.count;
    });
    if (changed) await audit('auth.password.published_reset', { entityType: 'User', entityId: u.id, after: { role: u.role } });
  }
  return { checked: users.length, reset: reset.map((u) => u.id), kept: kept.map((u) => u.id) };
}
