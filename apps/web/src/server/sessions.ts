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
 * Exception: the Flavrly Admin app has a slot of its own (client 'admin-app'), so a
 * phone and a browser can both be signed in, while a second phone ends the first.
 * That session is checked against its own UserSession row.
 *
 * Exception: KITCHEN accounts are shared by the tablets of one kitchen, so each
 * may hold up to KITCHEN_SESSION_CAP sessions, in browsers and in the Flavrly Kitchen
 * app (client 'kitchen-app') together. Those are checked against their own
 * UserSession row, so anything that revokes the rows still ends all of them.
 */

import { Role } from '@prisma/client';
import { prisma } from './db';

export const KITCHEN_SESSION_CAP = 5;
/** UserSession.revokedReason of a row whose saved login was used: the next row of that phone replaces it. */
export const RENEWED = 'renewed';

/** UserSession.client of the Flavrly Admin app. */
export const ADMIN_APP_CLIENT = 'admin-app';
/** Who may use the Flavrly Admin app. */
export const ADMIN_APP_ROLES: readonly Role[] = [Role.ADMIN, Role.SUPER_ADMIN, Role.ADMIN_ASSIST, Role.DEVELOPER, Role.QA, Role.GUEST];
/**
 * A label the caller chooses, so it proves nothing. All it does after a full sign-in is pick which of the
 * account's two slots is replaced; it never lets anybody in and never allows a third session.
 */
export const isAdminAppAgent = (userAgent: string | null | undefined) => /^FlavrlyAdmin\//.test(userAgent ?? '');

/** UserSession.client of the Flavrly Kitchen app. Like above, the label proves nothing: it takes one of the login's 5 places. */
export const KITCHEN_APP_CLIENT = 'kitchen-app';
export const isKitchenAppAgent = (userAgent: string | null | undefined) => /^FlavrlyKitchen\//.test(userAgent ?? '');
export const NOT_A_KITCHEN_LOGIN = 'This app is for kitchen logins. Restaurant admins use the Flavrly Admin app, or make a kitchen login under Team.';

/** An app session, and the saved login that goes with it, ends this long after the last full sign-in … */
export const APP_MAX_MS = 30 * 86_400_000;
/** … or after this long without an unlock. The order watch renews the cookie, but not this. */
export const APP_IDLE_MS = 7 * 86_400_000;
/** A kitchen tablet stands on a counter and is never unlocked, so for it every request counts as use. */
export const KITCHEN_APP_MAX_MS = 90 * 86_400_000;
export const KITCHEN_APP_IDLE_MS = 30 * 86_400_000;
export const appSessionEnd = (s: { client?: string | null; createdAt: Date; signedInAt: Date | null; usedAt: Date | null; lastSeenAt?: Date }) =>
  s.client === KITCHEN_APP_CLIENT
    ? new Date(Math.min(+(s.signedInAt ?? s.createdAt) + KITCHEN_APP_MAX_MS, +(s.lastSeenAt ?? s.createdAt) + KITCHEN_APP_IDLE_MS))
    : new Date(Math.min(+(s.signedInAt ?? s.createdAt) + APP_MAX_MS, +(s.usedAt ?? s.createdAt) + APP_IDLE_MS));

export interface NewSessionMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
}

/**
 * Start a fresh session for a just-authenticated user: revoke all of their
 * existing sessions of the same slot (KITCHEN: only those over the cap), create a new one, and make it the current session
 * (not for the two apps: their row is their slot). Returns
 * the new session id to stamp into the JWT, or null on a DB error (the caller
 * then refuses the login: a token without a session could not be revoked).
 */
export async function startSession(userId: string, meta: NewSessionMeta = {}): Promise<string | null> {
  try {
    const now = new Date();
    const session = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
      const mayUseApp = !!user && ADMIN_APP_ROLES.includes(user.role);
      if (mayUseApp && isAdminAppAgent(meta.userAgent)) {
        // No pointer decides which app session counts, so two sign-ins at once must wait for each other.
        await lockUser(tx, userId);
        await tx.userSession.updateMany({
          where: { userId, client: ADMIN_APP_CLIENT, revokedAt: null },
          data: { revokedAt: now, revokedReason: 'superseded' },
        });
        return tx.userSession.create({
          data: { userId, client: ADMIN_APP_CLIENT, userAgent: meta.userAgent, ipAddress: meta.ipAddress ?? null, signedInAt: now, usedAt: now },
        });
      }
      const kitchen = user?.role === Role.KITCHEN;
      // Two tablets that sign in at once must not both see a free place.
      if (kitchen) await lockUser(tx, userId);
      // KITCHEN keeps the tablets used most recently; everybody else is single device.
      const keep = kitchen
        ? await tx.userSession.findMany({
            // A tablet whose 90 days are over holds no place.
            where: { userId, revokedAt: null, OR: [{ client: null }, { client: KITCHEN_APP_CLIENT, signedInAt: { gt: new Date(+now - KITCHEN_APP_MAX_MS) } }] },
            orderBy: { lastSeenAt: 'desc' },
            take: KITCHEN_SESSION_CAP - 1,
            select: { id: true },
          })
        : [];
      await tx.userSession.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(mayUseApp ? { OR: [{ client: null }, { client: { not: ADMIN_APP_CLIENT } }] } : {}), // the app stays signed in
          ...(keep.length ? { id: { notIn: keep.map((s) => s.id) } } : {}),
        },
        data: { revokedAt: now, revokedReason: 'superseded' },
      });
      if (kitchen && isKitchenAppAgent(meta.userAgent)) {
        // Tablets share the account, and signedInAt tells their saved logins apart: no two may have the same.
        const last = await tx.userSession.findFirst({ where: { userId, client: KITCHEN_APP_CLIENT }, orderBy: { signedInAt: 'desc' }, select: { signedInAt: true } });
        const signedInAt = new Date(Math.max(+now, +(last?.signedInAt ?? 0) + 1));
        // No pointer to it: after a change of role it must not count as a browser session.
        return tx.userSession.create({
          data: { userId, client: KITCHEN_APP_CLIENT, userAgent: meta.userAgent, ipAddress: meta.ipAddress ?? null, signedInAt, usedAt: now },
        });
      }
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
 * is not revoked; the admin app: its own row, not revoked)? A token without a sid
 * is refused. A DB error is thrown, never answered: the caller (jwt callback)
 * denies that one request and keeps the cookie so the next one is re-checked.
 */
export async function isSessionActive(userId: string, sid: string | undefined | null): Promise<boolean> {
  if (!sid) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { currentSessionId: true, role: true } });
  if (!user) return false;
  if (user.role === Role.KITCHEN) {
    const row = await prisma.userSession.findUnique({ where: { id: sid }, select: { userId: true, revokedAt: true, client: true, createdAt: true, signedInAt: true, usedAt: true, lastSeenAt: true } });
    if (!row || row.userId !== userId || row.revokedAt) return false;
    if (row.client) {
      if (row.client !== KITCHEN_APP_CLIENT || +appSessionEnd(row) <= Date.now()) return false;
      if (Date.now() - +row.lastSeenAt < 60_000) return true; // it asks every 5 seconds: one write a minute is enough
    }
  } else if (user.currentSessionId !== sid) {
    if (!ADMIN_APP_ROLES.includes(user.role)) return false;
    const row = await prisma.userSession.findUnique({ where: { id: sid }, select: { userId: true, revokedAt: true, client: true, createdAt: true, signedInAt: true, usedAt: true } });
    if (!row || row.userId !== userId || row.revokedAt || row.client !== ADMIN_APP_CLIENT || +appSessionEnd(row) <= Date.now()) return false;
  }
  // Touch lastSeenAt opportunistically (fire-and-forget, never blocks auth).
  prisma.userSession.update({ where: { id: sid }, data: { lastSeenAt: new Date() } }).catch(() => {});
  return true;
}

type Tx = Pick<typeof prisma, 'userSession' | 'user' | '$queryRaw'>;
/** Whoever ends sessions waits for an unlock that is creating one (exchangeSavedLogin), and the other way round. */
export const lockUser = (tx: Pick<Tx, '$queryRaw'>, userId: string) => tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;

/** Revoke a single session (used by the security UI's "terminate" + on logout). */
export async function revokeSession(sessionId: string, reason = 'user_terminated'): Promise<void> {
  try {
    const row = await prisma.userSession.findUnique({ where: { id: sessionId }, select: { userId: true, client: true, signedInAt: true } });
    if (!row) return;
    const { userId, client, signedInAt } = row;
    await prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      await tx.userSession.updateMany({
        // Each use of a saved login replaces the row, so the one meant here may live on in a newer one.
        where: { revokedAt: null, OR: [{ id: sessionId }, ...((client === ADMIN_APP_CLIENT || client === KITCHEN_APP_CLIENT) && signedInAt ? [{ userId, client, signedInAt }] : [])] },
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

/** End every session of the user except `keepId`: the browser's, an app's and a rider's. */
export async function revokeOtherSessions(tx: Tx, userId: string, keepId: string | null, reason: string): Promise<number> {
  await lockUser(tx, userId);
  const { count } = await tx.userSession.updateMany({
    where: { userId, revokedAt: null, ...(keepId ? { id: { not: keepId } } : {}) },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
  // The pointer may name one of the sessions that just ended (the caller is the app, the browser was current).
  await tx.user.updateMany({ where: { id: userId, currentSessionId: keepId ? { not: keepId } : { not: null } }, data: { currentSessionId: null } });
  return count;
}

/** Recent login history for the security page (most recent first). */
export async function listSessions(userId: string, limit = 20) {
  const [rows, user] = await Promise.all([
    prisma.userSession.findMany({
      // 'renewed': the saved login of a phone went on in a newer row, so this was no sign-out.
      where: { userId, OR: [{ revokedReason: null }, { revokedReason: { not: RENEWED } }] },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true, client: true, userAgent: true, ipAddress: true, createdAt: true, lastSeenAt: true, revokedAt: true, signedInAt: true, usedAt: true, savedHash: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { currentSessionId: true, role: true } }),
  ]);
  return rows.map((r) => {
    const app = r.client === ADMIN_APP_CLIENT || r.client === KITCHEN_APP_CLIENT;
    const active = r.revokedAt === null && (app ? +appSessionEnd(r) > Date.now() : user?.role === Role.KITCHEN || r.id === user?.currentSessionId);
    return {
      id: r.id,
      userAgent: r.userAgent,
      ipAddress: r.ipAddress,
      createdAt: r.signedInAt ?? r.createdAt,
      lastSeenAt: r.lastSeenAt,
      active,
      /** A phone that gets back in with an unlock: when that was last used. */
      savedLoginUsedAt: active && app && r.savedHash ? r.usedAt : null,
      revokedAt: r.revokedAt,
    };
  });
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
