/**
 * Single-active-session enforcement + login history.
 *
 * The app uses stateless JWT sessions, so "log the other device out" can't rely
 * on a server session store alone. Instead:
 *   - On each successful login we create a UserSession row and point
 *     User.currentSessionId at it, revoking every prior session for that user.
 *   - The new session id (sid) is stamped into the JWT.
 *   - On every request the `jwt` callback calls isSessionActive(uid, sid). The
 *     moment a newer login rotates currentSessionId, the older device's sid no
 *     longer matches → its token is treated as invalid → forced logout.
 *
 * Exception: KITCHEN accounts are shared by the tablets of one kitchen, so each
 * may hold up to KITCHEN_SESSION_CAP sessions. Those are checked against their
 * own UserSession row, so anything that revokes the rows still ends all of them.
 */

import { Role } from '@prisma/client';
import { prisma } from './db';

export const KITCHEN_SESSION_CAP = 5;

export interface NewSessionMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
}

/**
 * Start a fresh session for a just-authenticated user: revoke all of their
 * existing sessions (KITCHEN: only those over the cap), create a new one, and make it the current session. Returns
 * the new session id to stamp into the JWT, or null on a DB error (the caller
 * then refuses the login: a token without a session could not be revoked).
 */
export async function startSession(userId: string, meta: NewSessionMeta = {}): Promise<string | null> {
  try {
    const now = new Date();
    const session = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
      // KITCHEN keeps the tablets used most recently; everybody else is single device.
      const keep = user?.role === Role.KITCHEN
        ? await tx.userSession.findMany({
            where: { userId, revokedAt: null, client: null },
            orderBy: { lastSeenAt: 'desc' },
            take: KITCHEN_SESSION_CAP - 1,
            select: { id: true },
          })
        : [];
      await tx.userSession.updateMany({
        where: { userId, revokedAt: null, ...(keep.length ? { id: { notIn: keep.map((s) => s.id) } } : {}) },
        data: { revokedAt: now, revokedReason: 'superseded' },
      });
      const created = await tx.userSession.create({
        data: {
          userId,
          userAgent: meta.userAgent ?? null,
          ipAddress: meta.ipAddress ?? null,
        },
      });
      await tx.user.update({ where: { id: userId }, data: { currentSessionId: created.id } });
      return created;
    });
    return session.id;
  } catch {
    return null;
  }
}

/**
 * Is `sid` still the user's current session (KITCHEN: any session of theirs that
 * is not revoked)? A token without a sid
 * is refused. A DB error is thrown, never answered: the caller (jwt callback)
 * denies that one request and keeps the cookie so the next one is re-checked.
 */
export async function isSessionActive(userId: string, sid: string | undefined | null): Promise<boolean> {
  if (!sid) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { currentSessionId: true, role: true } });
  if (!user) return false;
  if (user.role === Role.KITCHEN) {
    const row = await prisma.userSession.findUnique({ where: { id: sid }, select: { userId: true, revokedAt: true, client: true } });
    if (!row || row.userId !== userId || row.revokedAt || row.client) return false;
  } else if (user.currentSessionId !== sid) return false;
  // Touch lastSeenAt opportunistically (fire-and-forget, never blocks auth).
  prisma.userSession.update({ where: { id: sid }, data: { lastSeenAt: new Date() } }).catch(() => {});
  return true;
}

/** Revoke a single session (used by the security UI's "terminate" + on logout). */
export async function revokeSession(sessionId: string, reason = 'user_terminated'): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.userSession.update({
        where: { id: sessionId },
        data: { revokedAt: new Date(), revokedReason: reason },
      });
      // If this was someone's current session, clear the pointer so the token
      // stops validating immediately.
      await tx.user.updateMany({ where: { currentSessionId: sessionId }, data: { currentSessionId: null } });
    });
  } catch {
    /* best-effort */
  }
}

/** Recent login history for the security page (most recent first). */
export async function listSessions(userId: string, limit = 20) {
  const [rows, user] = await Promise.all([
    prisma.userSession.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, lastSeenAt: true, revokedAt: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { currentSessionId: true, role: true } }),
  ]);
  return rows.map((r) => ({
    id: r.id,
    userAgent: r.userAgent,
    ipAddress: r.ipAddress,
    createdAt: r.createdAt,
    lastSeenAt: r.lastSeenAt,
    active: r.revokedAt === null && (user?.role === Role.KITCHEN || r.id === user?.currentSessionId),
    revokedAt: r.revokedAt,
  }));
}

/** Rider token surfaces (UserSession.client). */
export type RiderClient = 'rider-app' | 'rider-web';

/**
 * Start a RIDER token session WITHOUT the all-roles single-session rule: a
 * rider may hold one native-app session and one web-portal session at the same
 * time. A new login revokes only older live sessions of the SAME surface (one
 * phone at a time / one browser at a time) and never touches
 * User.currentSessionId (that pointer belongs to NextAuth web logins and to the
 * super-admin "sign out everywhere" marker). Rider tokens are validated
 * against their own UserSession row (see rider-auth riderTokenActive).
 * Returns null on a DB error (caller answers 503).
 */
export async function startRiderSession(userId: string, client: RiderClient, meta: NewSessionMeta = {}): Promise<string | null> {
  try {
    const now = new Date();
    const created = await prisma.$transaction(async (tx) => {
      await tx.userSession.updateMany({
        where: { userId, client, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'superseded' },
      });
      return tx.userSession.create({
        data: { userId, client, userAgent: meta.userAgent ?? null, ipAddress: meta.ipAddress ?? null },
        select: { id: true },
      });
    });
    return created.id;
  } catch {
    return null;
  }
}
