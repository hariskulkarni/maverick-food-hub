/**
 * Saved login of the Flavrly Admin app: after one sign-in with password and authenticator, an unlock on the phone is
 * enough to get a new session. The Flavrly Kitchen app has one too, without an unlock: each tablet its own.
 *
 * It is not a thing of its own but a hash on the phone's UserSession row. Whatever revokes that row ends the saved
 * login with it: sign-out, "terminate", another phone, a new password, role, authenticator or suspension. When the
 * session cookie has only run out after 8 hours, the row is not revoked and the saved login still works.
 *
 * The phone makes the tokens and sends the next one with the present one. So when the answer gets lost, it can ask
 * again with the same pair, while the old token with any other partner means that somebody has a copy.
 */
import { createHash } from 'node:crypto';
import { Role, type User } from '@prisma/client';
import { getPlatformSecurity, ipMatchesAllowlist } from './2fa';
import { audit } from './audit';
import { alertSuperAdminSignIn, type SignInMeta } from './auth/signin-alert';
import { prisma } from './db';
import { ADMIN_APP_CLIENT, ADMIN_APP_ROLES, appSessionEnd, KITCHEN_APP_CLIENT, lockUser, RENEWED, revokeSession } from './sessions';
import { isBreakGlassEmail } from './user-totp';

/** Id of the sign-in provider: POST /api/auth/callback/saved-login. */
export const SAVED_LOGIN = 'saved-login';
/** 256 random bits in base64url. */
export const SAVED_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

const rolesOf = (client: string | null): readonly Role[] =>
  client === ADMIN_APP_CLIENT ? ADMIN_APP_ROLES : client === KITCHEN_APP_CLIENT ? [Role.KITCHEN] : [];

type Account = Pick<User, 'email' | 'role' | 'suspendedAt' | 'deletedAt' | 'totpEnabledAt' | 'mustChangePassword'>;
/** Why this account may have no saved login: the gates of the sign-in with a password. */
function refusal(u: Account, signedInAt: Date, client: string | null): string | null {
  return u.deletedAt ? 'deleted'
    : u.suspendedAt ? 'suspended'
    : !rolesOf(client).includes(u.role) ? 'role'
    : u.mustChangePassword ? 'must_change_password'
    : isBreakGlassEmail(u.email) ? 'breakglass' // never proved an authenticator
    : !u.totpEnabledAt || u.totpEnabledAt > signedInAt ? 'totp_not_enrolled' // or set up anew since
    : null;
}

/** Like the sign-in: settings that cannot be read may hold a list, so they refuse too. */
async function networkRefused(role: Role, ip: string | null): Promise<boolean> {
  if (role !== Role.SUPER_ADMIN) return false;
  const sec = await getPlatformSecurity().catch(() => null);
  return !sec || (!!sec.allowlist?.length && (!ip || !ipMatchesAllowlist(ip, sec.allowlist)));
}

/** Gives the phone of session `sid` a saved login, or replaces its present one. False when it may have none, or is not of the app `client`. */
export async function enableSavedLogin(sid: string, token: string, meta: SignInMeta, client = ADMIN_APP_CLIENT): Promise<boolean> {
  const row = await prisma.userSession.findUnique({ where: { id: sid }, include: { user: true } });
  if (!row?.signedInAt || row.client !== client || refusal(row.user, row.signedInAt, client)) return false;
  const { count } = await prisma.userSession.updateMany({ where: { id: sid, revokedAt: null }, data: { savedHash: hash(token), usedAt: new Date() } });
  if (!count) return false;
  await audit('auth.saved_login.create', { ...meta, actorId: row.userId, actorRole: row.user.role, entityType: 'User', entityId: row.userId }).catch(() => {});
  return true;
}

/** Ends it from a phone whose session has run out: the token itself proves which one. */
export async function endSavedLogin(token: string, meta: SignInMeta): Promise<void> {
  const row = await prisma.userSession.findUnique({ where: { savedHash: hash(token) }, select: { id: true, userId: true, revokedAt: true, revokedReason: true } });
  // An older token of a saved login that went on ends it too: both belong to this phone, or one of them is a copy.
  if (!row || (row.revokedAt && row.revokedReason !== RENEWED)) return;
  await revokeSession(row.id, 'logout');
  await audit('auth.saved_login.end', { ...meta, actorId: row.userId, entityType: 'User', entityId: row.userId }).catch(() => {});
}

export type Exchange =
  | { ok: true; user: { id: string; name: string | null; email: string | null; sid: string } }
  /** ended: for good. network: not from this address. */
  | { ok: false; code: 'ended' | 'network' };

/** Uses up `token`: a new session for the same phone, with `next` as its saved login. */
export async function exchangeSavedLogin(token: string, next: string, meta: SignInMeta): Promise<Exchange> {
  if (!SAVED_TOKEN.test(token) || !SAVED_TOKEN.test(next) || token === next) return { ok: false, code: 'ended' };
  const where = { savedHash: hash(token) };
  const known = await prisma.userSession.findUnique({ where, select: { userId: true } });

  const r = known && await prisma.$transaction(async (tx) => {
    const now = new Date();
    // Waits for a sign-in, a new password or a suspension that is being written, and reads everything after it.
    await lockUser(tx, known.userId);
    const row = await tx.userSession.findUnique({ where, include: { user: true } });
    if (!row?.signedInAt) return { why: 'unknown' };
    const { user, userId, signedInAt, client } = row;
    const live = !row.revokedAt ? row
      // All rows since one full sign-in are one saved login.
      : row.revokedReason === RENEWED ? await tx.userSession.findFirst({ where: { userId, client, signedInAt, revokedAt: null } })
      : null;
    if (!live) return { why: 'revoked', user };
    const why = live !== row && live.savedHash !== hash(next) ? 'reused' : +appSessionEnd(live) <= +now ? 'expired' : refusal(user, signedInAt, client);
    if (why) {
      await tx.userSession.update({ where: { id: live.id }, data: { revokedAt: now, revokedReason: `saved_login_${why}` } });
      return { why, user };
    }
    if (await networkRefused(user.role, meta.ipAddress)) return { why: 'network', user };
    if (live !== row) { // the same question once more: its answer got lost
      await tx.userSession.update({ where: { id: live.id }, data: { usedAt: now } });
      return { user, sid: live.id };
    }
    await alertSuperAdminSignIn(user, meta, false);
    await tx.userSession.update({ where: { id: row.id }, data: { revokedAt: now, revokedReason: RENEWED } });
    const created = await tx.userSession.create({
      data: { userId, client, userAgent: meta.userAgent, ipAddress: meta.ipAddress, signedInAt, usedAt: now, savedHash: hash(next) },
    });
    return { user, sid: created.id };
  });

  const who = r?.user ? { actorId: r.user.id, actorRole: r.user.role, entityId: r.user.id } : {};
  if (!r?.sid) {
    const why = r?.why ?? 'unknown';
    await audit('auth.login.failed', { ...meta, ...who, entityType: 'User', after: { reason: `saved_login_${why}`, provider: SAVED_LOGIN } }).catch(() => {});
    return { ok: false, code: why === 'network' ? 'network' : 'ended' };
  }
  await audit('auth.login.success', { ...meta, ...who, entityType: 'User', after: { provider: SAVED_LOGIN } }).catch(() => {});
  return { ok: true, user: { id: r.user.id, name: r.user.name, email: r.user.email, sid: r.sid } };
}
