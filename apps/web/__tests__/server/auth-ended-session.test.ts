import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ raw: null as unknown, find: vi.fn(async () => []) }));
vi.mock('next-auth', () => ({ default: () => ({ handlers: {}, auth: async () => h.raw, signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock('next-auth/providers/credentials', () => ({ default: (c: unknown) => c }));
vi.mock('next-auth/providers/google', () => ({ default: (c: unknown) => c }));
vi.mock('@/server/auth.config', () => ({ authEdgeConfig: {} }));
vi.mock('@/server/db', () => ({ prisma: { address: { findMany: h.find } } }));

import { auth } from '@/server/auth';
import { GET } from '@/app/api/customer/addresses/route';

beforeEach(() => h.find.mockClear());

// What NextAuth returns when the session callback gives null: the token as the user.
it.each([
  ['ended', { user: { invalid: true } }],
  ['not checked', { user: { uid: 'u1', role: 'SUPER_ADMIN', unverified: true } }],
  ['none', null],
])('a session that is %s is nobody', async (_name, raw) => {
  h.raw = raw;
  expect(await auth()).toBeNull();
  expect((await GET()).status).toBe(401);
  expect(h.find).not.toHaveBeenCalled();
});

it('a good session stays', async () => {
  h.raw = { user: { id: 'u1', role: 'CUSTOMER' } };
  expect(await auth()).toBe(h.raw);
  expect((await GET()).status).toBe(200);
});
