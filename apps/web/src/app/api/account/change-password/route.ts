/**
 * POST /api/account/change-password — signed-in user changes their own
 * password. Verifies the current password, sets the new hash and revokes all
 * OTHER sessions while keeping the caller's current one alive.
 * Passwords are never logged, audited or returned.
 */
import { NextRequest } from 'next/server';
import argon2 from 'argon2';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { revokeOtherSessions } from '@/server/sessions';
import { requestMeta } from '@/server/http/client-ip';
import { rateLimit } from '@/server/http/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(12).max(200),
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', message: 'New password must be at least 12 characters.' }, { status: 400 });
  }
  const { currentPassword, newPassword } = parsed.data;

  // Per account: a stolen session must not be able to guess the password from many IPs.
  const rl = await rateLimit(req, { name: 'account-change-password', key: session.user.id, ignoreIp: true, limit: 10, windowMs: 900_000 });
  if (!rl.ok) return Response.json({ error: 'rate_limited', message: 'Too many attempts. Try again in 15 minutes.' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } });

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, passwordHash: true, currentSessionId: true, role: true, deletedAt: true },
  });
  const ok = !!user && !user.deletedAt && !!user.passwordHash && (await argon2.verify(user.passwordHash, currentPassword).catch(() => false));
  if (!user || !ok) {
    await audit('auth.login.failed', { ...requestMeta(req.headers), actorId: session.user.id, entityType: 'User', entityId: session.user.id, after: { reason: 'bad_password', via: 'account.change-password' } }).catch(() => {});
    return Response.json({ error: 'invalid_current' }, { status: 400 });
  }

  const passwordHash = await argon2.hash(newPassword);
  // A kitchen login is open on several tablets; all of them sign in again.
  const keepId = user.role === 'KITCHEN' ? null : (session.sid ?? user.currentSessionId);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
    await revokeOtherSessions(tx, user.id, keepId, 'password_changed');
    // The phone that asks stays signed in, but its saved login was made with the old password.
    if (keepId) await tx.userSession.updateMany({ where: { id: keepId }, data: { savedHash: null } });
  });

  await audit('account.password.change', {
    ...requestMeta(req.headers),
    actorId: user.id,
    actorRole: session.user.role,
    entityType: 'User',
    entityId: user.id,
    after: { otherSessionsRevoked: true },
  }).catch(() => {});
  return Response.json({ ok: true });
}
