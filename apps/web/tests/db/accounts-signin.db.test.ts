/** Signup email confirmation and the per-account authenticator limit, against real Postgres. */
import { describe, expect, it, vi } from 'vitest';
import { prisma, uid } from './fixtures';

vi.mock('@/server/notifications', () => ({ notify: { email: vi.fn(async () => ({ ok: true })) } }));

import { answerConfirmLink, confirmLinkRestaurant, newConfirmToken, unprovenSignupPath, NOT_MINE_REASON } from '@/server/auth/email-confirmation';
import { claimTotpTry, totpWaitMs } from '@/server/user-totp';
import { recordLoginFailure, recordLoginSuccess } from '@/server/2fa';

async function applicant(over: { status?: 'PENDING' | 'REJECTED' | 'ACTIVE'; approvedAt?: Date; noRow?: boolean } = {}) {
  const id = uid();
  const t = newConfirmToken();
  const user = await prisma.user.create({
    data: { email: `app-${id}@example.test`, role: 'ADMIN', ...(over.noRow ? {} : { emailConfirmation: { create: t.data } }) },
  });
  const restaurant = await prisma.restaurant.create({
    data: {
      slug: `r-${id}`, name: `R ${id}`, ownerUserId: user.id, status: over.status ?? 'PENDING', approvedAt: over.approvedAt,
      members: { create: { userId: user.id, role: 'ADMIN' } },
    },
  });
  const session = await prisma.userSession.create({ data: { userId: user.id } });
  await prisma.user.update({ where: { id: user.id }, data: { currentSessionId: session.id } });
  return { user, restaurant, session, raw: t.raw };
}
const reload = async (a: Awaited<ReturnType<typeof applicant>>) => ({
  user: await prisma.user.findUniqueOrThrow({ where: { id: a.user.id }, include: { emailConfirmation: true } }),
  restaurant: await prisma.restaurant.findUniqueOrThrow({ where: { id: a.restaurant.id } }),
  session: await prisma.userSession.findUniqueOrThrow({ where: { id: a.session.id } }),
});

describe('signup email confirmation', () => {
  it('"mine" confirms once and changes nothing else', async () => {
    const a = await applicant();
    expect(await confirmLinkRestaurant(a.raw)).toBe(a.restaurant.name);
    const twice = await Promise.all([answerConfirmLink(a.raw, true), answerConfirmLink(a.raw, true)]);
    expect(twice.sort()).toEqual(['confirmed', 'invalid']);
    const now = await reload(a);
    expect(now.user.email).toBe(a.user.email);
    expect(now.user.emailConfirmation).toMatchObject({ tokenHash: null, confirmedAt: expect.any(Date) });
    expect(now.restaurant.status).toBe('PENDING');
    expect(now.session.revokedAt).toBeNull();
    expect(await unprovenSignupPath(a.user.id)).toBeNull();
  });

  it('"not mine" frees the address, closes the application and ends the stranger\'s sessions', async () => {
    const a = await applicant();
    expect(await answerConfirmLink(a.raw, false)).toBe('released');
    const now = await reload(a);
    expect(now.user.email).toBeNull();
    expect(now.user.currentSessionId).not.toBe(a.session.id);
    expect(now.session.revokedAt).not.toBeNull();
    expect(now.restaurant).toMatchObject({ status: 'REJECTED', rejectedReason: NOT_MINE_REASON });
    expect(await answerConfirmLink(a.raw, true)).toBe('invalid');
    // The real owner can now have an account of their own.
    await prisma.user.create({ data: { email: a.user.email } });
  });

  it('refuses an expired and an unknown link', async () => {
    const a = await applicant();
    await prisma.emailConfirmation.update({ where: { userId: a.user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await answerConfirmLink(a.raw, false)).toBe('invalid');
    expect(await confirmLinkRestaurant(a.raw)).toBeNull();
    expect(await answerConfirmLink('nonsense', true)).toBe('invalid');
    expect((await reload(a)).user.email).toBe(a.user.email);
  });

  it('Google: a waiting or rejected signup asks; a live restaurant or an account without a row never does', async () => {
    for (const status of ['PENDING', 'REJECTED'] as const) {
      const a = await applicant({ status });
      const path = await unprovenSignupPath(a.user.id);
      expect(path).toMatch(/^\/confirm-email\?token=/);
      expect(await answerConfirmLink(path!.split('=')[1], false)).toBe('released');
    }
    const live = await applicant({ status: 'ACTIVE', approvedAt: new Date() });
    expect(await unprovenSignupPath(live.user.id)).toBeNull();
    expect(await answerConfirmLink(live.raw, false)).toBe('live');
    expect((await reload(live)).user.email).toBe(live.user.email);
    expect(await unprovenSignupPath((await applicant({ noRow: true })).user.id)).toBeNull();
    // Staff of another, live restaurant is not just an applicant.
    const staff = await applicant();
    await prisma.restaurantUser.create({ data: { userId: staff.user.id, restaurantId: live.restaurant.id, role: 'ADMIN' } });
    expect(await unprovenSignupPath(staff.user.id)).toBeNull();
  });
});

describe('authenticator guesses per account', () => {
  const email = () => `t-${uid()}@example.test`;
  const tries = async (e: string, n: number) => (await Promise.all(Array.from({ length: n }, () => claimTotpTry(e, 15)))).filter(Boolean).length;

  it('60 parallel guesses get 10 tries, then one per lockout period', async () => {
    const e = email();
    expect(await tries(e, 60)).toBe(10);
    expect(await totpWaitMs(e)).toBeGreaterThan(14 * 60_000);
    await prisma.loginLockout.update({ where: { email: `${e}|totp` }, data: { lockedUntil: new Date(Date.now() - 1) } });
    expect(await tries(e, 20)).toBe(1);
  });
  it('failures without the password never count, and a sign-in or Unlock clears it', async () => {
    const e = email();
    for (let i = 0; i < 12; i++) await recordLoginFailure(e, 15, `192.0.2.${i}`);
    expect(await totpWaitMs(e)).toBe(0);
    expect(await tries(e, 11)).toBe(10);
    await recordLoginSuccess(e);
    expect(await totpWaitMs(e)).toBe(0);
    expect(await claimTotpTry(e, 15)).toBe(true);
  });
  it('starts again after 24 hours', async () => {
    const e = email();
    await tries(e, 10);
    await prisma.loginLockout.update({ where: { email: `${e}|totp` }, data: { firstFailureAt: new Date(Date.now() - 25 * 3600_000) } });
    expect(await tries(e, 12)).toBe(10);
  });
});
