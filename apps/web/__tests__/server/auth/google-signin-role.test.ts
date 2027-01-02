/**
 * F1 — Google sign-in is a CUSTOMER login factor only. An existing staff /
 * platform / rider account must never get a session from Google alone (that
 * would bypass password, TOTP and the super-admin IP allowlist).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { db, auditFn } = vi.hoisted(() => ({
  db: {
    user: { findUnique: vi.fn(), findFirst: vi.fn(async () => null), create: vi.fn(), update: vi.fn() },
    emailConfirmation: { updateMany: vi.fn(async (_a: any) => ({ count: 0 })) },
    auditLog: { findMany: vi.fn(async () => [] as any[]) },
    $queryRaw: vi.fn(),
    userSession: { updateMany: vi.fn(), create: vi.fn(async () => ({ id: 'marker' })) },
  },
  auditFn: vi.fn(async () => {}),
}));
vi.mock('@/server/db', () => ({ prisma: db }));
vi.mock('@/server/audit', () => ({ audit: auditFn }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-auth', () => ({ default: () => ({ handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock('next-auth/providers/credentials', () => ({ default: (c: unknown) => c }));
vi.mock('next-auth/providers/google', () => ({ default: (c: unknown) => c }));
vi.mock('@/server/auth.config', () => ({ authEdgeConfig: {} }));
vi.mock('@/server/signup-bonus', () => ({ grantSignupBonus: vi.fn(async () => {}) }));

vi.mock('@/server/otp', () => ({ sendOtp: vi.fn(), verifyOtp: vi.fn(async () => false) }));

import { authConfig } from '@/server/auth';
import { verifyOtp } from '@/server/otp';

const signIn = (email: string) =>
  (authConfig.callbacks!.signIn as any)({ user: { email, name: 'X' }, account: { provider: 'google' } });

beforeEach(() => { vi.clearAllMocks(); });

describe('F1: Google sign-in only for CUSTOMER accounts', () => {
  it('existing CUSTOMER signs in (control)', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'c1', role: 'CUSTOMER', deletedAt: null, suspendedAt: null });
    expect(await signIn('c@x.com')).toBe(true);
  });

  for (const role of ['SUPER_ADMIN', 'ADMIN', 'KITCHEN', 'RIDER', 'ADMIN_ASSIST', 'DEVELOPER', 'QA', 'GUEST']) {
    it(`existing ${role} is refused and audited`, async () => {
      db.user.findUnique.mockResolvedValue({ id: 'u1', role, deletedAt: null, suspendedAt: null });
      expect(await signIn('staff@x.com')).toBe(false);
      expect(auditFn).toHaveBeenCalledWith('auth.login.failed', expect.objectContaining({
        after: expect.objectContaining({ reason: 'google_role_blocked', provider: 'google' }),
      }));
    });
  }

  it('an unconfirmed, never approved signup sends the address owner to say whose it is', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'u1', role: 'ADMIN', deletedAt: null, suspendedAt: null });
    db.emailConfirmation.updateMany.mockResolvedValueOnce({ count: 1 });
    expect(await signIn('owner@x.com')).toMatch(/^\/confirm-email\?token=[\w-]{43}$/);
    expect(db.emailConfirmation.updateMany.mock.calls[0][0].where).toMatchObject({ userId: 'u1', confirmedAt: null });
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('an address Google has not verified is refused', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'c1', role: 'CUSTOMER', deletedAt: null, suspendedAt: null });
    const args = { user: { email: 'c@x.com' }, account: { provider: 'google' } };
    expect(await (authConfig.callbacks!.signIn as any)({ ...args, profile: { email_verified: false } })).toBe(false);
    expect(await (authConfig.callbacks!.signIn as any)({ ...args, profile: { email_verified: true } })).toBe(true);
  });

  it('suspended CUSTOMER is refused', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'c2', role: 'CUSTOMER', deletedAt: null, suspendedAt: new Date() });
    expect(await signIn('c2@x.com')).toBe(false);
  });
});

describe('an email somebody only typed does not open their phone account', () => {
  const typed = { action: 'user.profile.update', after: { fields: ['name', 'email'] } };
  const phoneAccount = { id: 'p1', role: 'CUSTOMER', phone: '+919999900001', email: 'v@x.com', deletedAt: null, suspendedAt: null };
  const run = async () => {
    const user: any = { email: 'v@x.com', name: 'V' };
    const result = await (authConfig.callbacks!.signIn as any)({ user, account: { provider: 'google' } });
    return { result, id: user.id };
  };
  beforeEach(() => {
    db.user.findUnique.mockResolvedValue(phoneAccount);
    db.user.create.mockResolvedValue({ id: 'new1' });
    db.auditLog.findMany.mockResolvedValue([]);
  });

  it('frees the address and starts a new account', async () => {
    db.auditLog.findMany.mockResolvedValue([typed]);
    expect(await run()).toEqual({ result: true, id: 'new1' });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { email: null } });
  });
  it('a rider who typed it does not block its owner, and is not signed in', async () => {
    db.user.findUnique.mockResolvedValue({ ...phoneAccount, role: 'RIDER' });
    db.auditLog.findMany.mockResolvedValue([typed]);
    expect(await run()).toEqual({ result: true, id: 'new1' });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { email: null } });
  });
  it('a rider with no phone is still refused', async () => {
    db.user.findUnique.mockResolvedValue({ ...phoneAccount, role: 'RIDER', phone: null });
    db.auditLog.findMany.mockResolvedValue([typed]);
    expect((await run()).result).toBe(false);
  });
  it.each([
    ['nobody typed it', []],
    ['only the name was edited', [{ action: 'user.profile.update', after: { fields: ['name'] } }]],
    ['Google was linked after it was typed', [{ action: 'customer.google.linked', after: null }, typed]],
  ])('signs in as before when %s', async (_n, rows) => {
    db.auditLog.findMany.mockResolvedValue(rows);
    expect(await run()).toEqual({ result: true, id: 'p1' });
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it('invite-only: refused, and the phone account is left alone', async () => {
    vi.stubEnv('ALLOW_CUSTOMER_SELF_SIGNUP', 'false');
    db.auditLog.findMany.mockResolvedValue([typed]);
    expect((await run()).result).toBe('/login/invite-only');
    expect(db.user.update).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
  it('a Google-only account (no phone) is kept, and its older sessions end', async () => {
    db.user.findUnique.mockResolvedValue({ ...phoneAccount, phone: null });
    db.auditLog.findMany.mockResolvedValue([typed]);
    expect(await run()).toEqual({ result: true, id: 'p1' });
    expect(db.userSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'p1', revokedAt: null } }));
    expect(auditFn).toHaveBeenCalledWith('customer.email.verified', expect.objectContaining({ entityId: 'p1' }));
  });
});

it('phone sign-in only ever accepts a login code', async () => {
  const provider = (authConfig.providers as any[]).find((p) => p.id === 'phone-otp');
  await provider.authorize({ phone: '9999900001', code: '123456', purpose: 'phone_verify' });
  expect(verifyOtp).toHaveBeenCalledWith({ phone: '+919999900001', code: '123456', purpose: 'login' });
});
