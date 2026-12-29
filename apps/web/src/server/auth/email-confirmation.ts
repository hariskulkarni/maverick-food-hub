/**
 * Email typed at restaurant signup. The mailbox owner gets a single-use link
 * (sha256 stored, 24 h) to /confirm-email and says "mine" or "not mine". Signup and
 * approval never wait for it: without an email provider nothing can be sent, so the
 * reviewer sees "not confirmed" instead. A password-reset link proves the address too.
 */
import crypto from 'node:crypto';
import { RestaurantStatus, Role, type Prisma } from '@prisma/client';
import { prisma } from '../db';
import { audit } from '../audit';
import { log } from '../log';
import { notify } from '../notifications';
import { revokeAllSessions } from '../platform-user-admin';
import { resetLinkBase, sha256hex } from './password-reset';
import { brand } from '@/lib/brand';

const TTL_MS = 24 * 60 * 60_000;
export const NOT_MINE_REASON = 'The owner of the email address said they did not send this application.';

/** An applicant none of whose restaurants ever went live. */
const wentLive: Prisma.RestaurantWhereInput = {
  OR: [{ approvedAt: { not: null } }, { status: { in: [RestaurantStatus.ACTIVE, RestaurantStatus.SUSPENDED] } }],
};
const applicantOnly: Prisma.UserWhereInput = {
  role: Role.ADMIN,
  ownedRestaurants: { none: wentLive },
  restaurantMemberships: { none: { restaurant: wentLive } },
};

/** A fresh token; `data` goes into the user's EmailConfirmation row, `raw` only to the mailbox owner. */
export function newConfirmToken() {
  const raw = crypto.randomBytes(32).toString('base64url');
  return { raw, data: { tokenHash: sha256hex(raw), expiresAt: new Date(Date.now() + TTL_MS) } };
}

const pathFor = (raw: string) => `/confirm-email?token=${raw}`;

async function send(to: string, subject: string, text: string): Promise<void> {
  try {
    // This template name is the one whose token links the journal and the logs hide.
    const r = await notify.email({ to, subject, body: text, template: 'password-reset' });
    if (!r.ok) log.warn({ err: r.error }, 'signup email not delivered');
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'signup email send threw');
  }
}

// Neither email repeats what was typed into the form: a stranger may have typed it.
export function sendConfirmEmail(to: string, raw: string): Promise<void> {
  return send(to, `Confirm your email for ${brand.name}`,
    `A restaurant application on ${brand.name} was sent with this email address.\n\n` +
    `Tell us whether it was you (link valid for 24 hours, single use):\n${resetLinkBase()}${pathFor(raw)}\n\n` +
    `If it was not you, open the link and choose "This was not me".`);
}
export function sendAddressTakenEmail(to: string): Promise<void> {
  return send(to, `Your ${brand.name} account`,
    `Somebody sent a restaurant application on ${brand.name} with this email address. The address already has an account, so no application was made and nothing was changed.\n\n` +
    `If it was you, sign in with that account, or send the form again with another email address. If it was not you, you can ignore this email.`);
}

/**
 * Google has just proven this address. When it sits on a signup that nobody approved and
 * nobody confirmed, the path where its owner says whose signup it is; otherwise null.
 */
export async function unprovenSignupPath(userId: string): Promise<string | null> {
  const { raw, data } = newConfirmToken();
  const hit = await prisma.emailConfirmation.updateMany({ where: { userId, confirmedAt: null, user: applicantOnly }, data });
  return hit.count === 1 ? pathFor(raw) : null;
}

const live = (raw: string) => ({ tokenHash: sha256hex(raw), confirmedAt: null, expiresAt: { gt: new Date() } });

/** Name of the restaurant the link is about, or null for a used, expired or unknown link. */
export async function confirmLinkRestaurant(raw: string): Promise<string | null> {
  const row = await prisma.emailConfirmation.findFirst({
    where: live(raw),
    select: { user: { select: { ownedRestaurants: { orderBy: { createdAt: 'asc' }, take: 1, select: { name: true } } } } },
  });
  return row ? row.user.ownedRestaurants[0]?.name ?? 'a restaurant' : null;
}

export type ConfirmAnswer = 'confirmed' | 'released' | 'live' | 'invalid';

export async function answerConfirmLink(raw: string, mine: boolean, meta: { ipAddress?: string | null; userAgent?: string | null } = {}): Promise<ConfirmAnswer> {
  const row = await prisma.emailConfirmation.findFirst({ where: live(raw), select: { userId: true } });
  if (!row) return 'invalid';
  const { userId } = row;
  const note = { ...meta, entityType: 'User', entityId: userId };

  if (mine) {
    const used = await prisma.emailConfirmation.updateMany({ where: { userId, ...live(raw) }, data: { confirmedAt: new Date(), tokenHash: null } });
    if (used.count !== 1) return 'invalid';
    await audit('signup.email.confirmed', note).catch(() => {});
    return 'confirmed';
  }

  // Frees the address and ends the application. A restaurant that ever went live is left alone.
  const released = await prisma.$transaction(async (tx) => {
    const used = await tx.emailConfirmation.updateMany({ where: { userId, ...live(raw), user: applicantOnly }, data: { tokenHash: null } });
    if (used.count !== 1) return false;
    await tx.user.update({ where: { id: userId }, data: { email: null } });
    await revokeAllSessions(tx, userId, 'email_not_theirs');
    await tx.restaurant.updateMany({ where: { ownerUserId: userId, status: RestaurantStatus.PENDING }, data: { status: RestaurantStatus.REJECTED, rejectedReason: NOT_MINE_REASON } });
    return true;
  });
  if (!released) return 'live';
  await audit('signup.email.released', note).catch(() => {});
  return 'released';
}
