/** An account staff made for a phone order: its owner's first own sign-in is their sign-up, once. */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.NEXTAUTH_SECRET ??= 'fake-secret-for-tests'; });
vi.mock('next-auth', () => ({ default: () => ({ handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }), CredentialsSignin: class extends Error {} }));
vi.mock('next-auth/providers/credentials', () => ({ default: (o: object) => o }));
vi.mock('next-auth/providers/google', () => ({ default: (o: object) => o }));
vi.mock('@/server/otp', () => ({ verifyOtp: vi.fn(async () => true) }));
vi.mock('@/server/msg91-widget', () => ({ verifyWidgetAccessToken: vi.fn(async (_: string, phone: string) => ({ ok: true, phone })) }));

import { authConfig } from '@/server/auth';
import { linkGoogleToPhoneAccount, mintLinkTicket } from '@/server/customer-phone';
import { prisma, uid } from './fixtures';

let n = 0;
const newPhone = () => `+919${String(Date.now()).slice(-6)}${String(++n).padStart(3, '0')}`;
type Provider = { id?: string; authorize?: (c: object) => Promise<{ id: string } | null> };
const signIn = (id: string, phone: string) => (authConfig.providers as unknown as Provider[]).find((p) => p.id === id)!.authorize!({ phone, code: '123456', accessToken: 'x' });
const caller = (phone: string) => prisma.user.create({ data: { role: 'CUSTOMER', phone, name: 'Typed By Staff', createdByPhoneOrder: true } });
const bonuses = (userId: string) => prisma.signupBonusGrant.count({ where: { userId, revokedAt: null } });

beforeAll(async () => {
  const on = { isActive: true, phoneCheckEnabled: true, ipCheckEnabled: false };
  await prisma.signupBonusConfig.upsert({ where: { id: 'singleton' }, create: on, update: on });
});
afterAll(async () => {
  await prisma.signupBonusConfig.updateMany({ data: { isActive: false } });
  await prisma.$disconnect();
});

it.each(['phone-otp', 'msg91-widget'])('%s: bonus on the first own sign-in, not again', async (provider) => {
  const phone = newPhone();
  const u = await caller(phone);
  expect((await signIn(provider, phone))?.id).toBe(u.id);
  expect(await bonuses(u.id)).toBe(1);
  expect(await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ createdByPhoneOrder: false, phoneVerifiedAt: expect.any(Date) });
  await prisma.signupBonusGrant.deleteMany({ where: { userId: u.id } });
  await signIn(provider, phone);
  expect(await bonuses(u.id)).toBe(0);
});

it('an ordinary old account gets nothing new', async () => {
  const phone = newPhone();
  const u = await prisma.user.create({ data: { role: 'CUSTOMER', phone } });
  await signIn('phone-otp', phone);
  expect(await bonuses(u.id)).toBe(0);
});

it('a phone order opens no way around the closed sign-up', async () => {
  const phone = newPhone();
  await caller(phone);
  process.env.ALLOW_CUSTOMER_SELF_SIGNUP = 'false';
  try {
    expect(await signIn('phone-otp', phone)).toBeNull();
  } finally {
    delete process.env.ALLOW_CUSTOMER_SELF_SIGNUP;
  }
});

it('linking a Google account counts too, and the person’s own name wins', async () => {
  const phone = newPhone();
  const to = await caller(phone);
  const from = await prisma.user.create({ data: { role: 'CUSTOMER', email: `g-${uid()}@test.invalid`, name: 'Own Name' } });
  expect(await linkGoogleToPhoneAccount(mintLinkTicket({ from: from.id, to: to.id, phone }))).toMatchObject({ id: to.id, name: 'Own Name' });
  expect(await bonuses(to.id)).toBe(1);
});
