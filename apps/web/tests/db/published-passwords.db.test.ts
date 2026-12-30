/** Real Postgres: accounts on a published password are locked and signed out; everyone else is untouched. */
import crypto from 'node:crypto';
import argon2 from 'argon2';
import { afterAll, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import { passwordMatches } from '@/server/auth/password';
import { resetPublishedPasswords } from '@/server/published-passwords';

afterAll(() => prisma.$disconnect());

it('resets published passwords but never the last super admin', async () => {
  const old = `made-up-${crypto.randomUUID()}`;
  const make = async (role: 'ADMIN' | 'SUPER_ADMIN' | 'KITCHEN', password: string) => {
    const u = await prisma.user.create({ data: { role, email: `pp-${crypto.randomUUID()}@test.invalid`, passwordHash: await argon2.hash(password) } });
    const s = await prisma.userSession.create({ data: { userId: u.id } });
    return prisma.user.update({ where: { id: u.id }, data: { currentSessionId: s.id } });
  };
  const get = (u: { id: string }) => prisma.user.findUniqueOrThrow({ where: { id: u.id } });
  // Other tests leave super admins behind; park them so that ours is the last one.
  await prisma.user.updateMany({ where: { role: 'SUPER_ADMIN' }, data: { suspendedAt: new Date() } });
  const boss = await make('SUPER_ADMIN', old);
  const admin = await make('ADMIN', old);
  const fine = await make('KITCHEN', 'made-up-other-pass');

  expect((await resetPublishedPasswords([old], false)).reset).toEqual([admin.id]);
  expect((await get(admin)).passwordHash).toBe(admin.passwordHash); // the preview changes nothing

  const r = await resetPublishedPasswords(['made-up-unused', old], true);
  expect(r).toMatchObject({ reset: [admin.id], kept: [boss.id] });
  const after = await get(admin);
  expect(await passwordMatches(after.passwordHash, old)).toBe(false);
  expect(after.mustChangePassword).toBe(true);
  expect(await prisma.userSession.count({ where: { userId: admin.id, revokedAt: null } })).toBe(0);
  expect(after.currentSessionId).not.toBe(admin.currentSessionId);
  for (const u of [boss, fine]) expect(await get(u)).toMatchObject({ passwordHash: u.passwordHash, currentSessionId: u.currentSessionId });

  await make('SUPER_ADMIN', 'made-up-second-boss');
  expect(await resetPublishedPasswords([old], true)).toMatchObject({ reset: [boss.id], kept: [] });
});
