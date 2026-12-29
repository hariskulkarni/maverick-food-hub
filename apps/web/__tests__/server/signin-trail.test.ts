/**
 * Staff sign-in trail: success, failure and break-glass rows carry IP and user
 * agent; a super-admin sign-in from a new IP or device, and any break-glass
 * sign-in, is pushed to the other active super admins and can never block the
 * login; unreadable security settings refuse a super admin.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  db: {
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    userSession: { findFirst: vi.fn() },
    $queryRaw: vi.fn(async () => [] as unknown[]),
  },
  verify: vi.fn(async () => true),
  audit: vi.fn(async (..._a: any[]) => {}),
  push: vi.fn(async (..._a: any[]) => ({ sent: 1 })),
  settings: vi.fn(async () => ({}) as any),
  failure: vi.fn(),
  start: vi.fn(async () => 'sid' as string | null),
  active: vi.fn(async () => true),
}));
vi.mock('@/server/db', () => ({ prisma: h.db }));
vi.mock('argon2', () => ({ default: { verify: h.verify } }));
vi.mock('@/server/audit', () => ({ audit: h.audit }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/push/webpush', () => ({ sendWebPush: h.push }));
vi.mock('@/server/2fa', () => ({
  getPlatformSecurity: h.settings, ipMatchesAllowlist: () => true, isLockedOut: async () => false,
  recordLoginFailure: h.failure, recordLoginSuccess: vi.fn(),
}));
vi.mock('@/server/otp', () => ({ sendOtp: vi.fn(), verifyOtp: vi.fn() }));
vi.mock('@/server/user-totp', async (orig) => ({
  ...(await orig<typeof import('@/server/user-totp')>()),
  consumeUserTotp: async () => true,
}));
vi.mock('@/server/sessions', () => ({ startSession: h.start, isSessionActive: h.active, revokeSession: vi.fn() }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-auth', () => ({ default: () => ({ handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock('next-auth/providers/credentials', () => ({ default: (c: unknown) => c }));
vi.mock('next-auth/providers/google', () => ({ default: (c: unknown) => c }));
vi.mock('@/server/auth.config', () => ({ authEdgeConfig: {} }));

import { authConfig } from '@/server/auth';

const provider = (authConfig.providers as any[]).find((p) => p.id === 'email-password');
const login = () =>
  provider.authorize({ email: 'Boss@Example.com', password: 'p', totp: '123456' }, { headers: new Headers({ 'x-real-ip': '192.0.2.9', 'user-agent': 'TestBrowser' }) });
const META = { ipAddress: '192.0.2.9', userAgent: 'TestBrowser' };
const user = (over = {}) => ({ id: 'su1', email: 'boss@example.com', role: 'SUPER_ADMIN', name: null, passwordHash: 'h', totpEnabledAt: new Date(), suspendedAt: null, deletedAt: null, mustChangePassword: false, ...over });
const rows = (action: string) => h.audit.mock.calls.filter((c) => c[0] === action).map((c) => c[1]);

beforeEach(() => {
  vi.clearAllMocks();
  h.verify.mockResolvedValue(true);
  h.settings.mockResolvedValue({});
  h.db.user.findUnique.mockResolvedValue(user());
  h.db.user.findMany.mockResolvedValue([{ id: 'su2' }]);
  h.db.userSession.findFirst.mockResolvedValue({ id: 's' });
  h.push.mockResolvedValue({ sent: 1 });
  h.start.mockResolvedValue('sid');
  h.active.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('audit rows', () => {
  it('success carries IP and user agent', async () => {
    expect(await login()).toMatchObject({ id: 'su1' });
    expect(rows('auth.login.success')).toEqual([expect.objectContaining({ ...META, actorId: 'su1', entityId: 'su1' })]);
  });
  it('a wrong password and an unknown account both leave a row', async () => {
    h.verify.mockResolvedValue(false);
    expect(await login()).toBeNull();
    h.db.user.findUnique.mockResolvedValue(null);
    expect(await login()).toBeNull();
    expect(rows('auth.login.failed').map((r) => [r.after.reason, r.ipAddress, r.userAgent])).toEqual([
      ['bad_password', '192.0.2.9', 'TestBrowser'],
      ['unknown_account', '192.0.2.9', 'TestBrowser'],
    ]);
  });
  it('an account stored with capitals still signs in', async () => {
    h.db.user.findUnique.mockImplementation(async ({ where }: any) => (where.id === 'su1' ? user({ email: 'Boss@Example.com' }) : null));
    h.db.$queryRaw.mockResolvedValueOnce([{ id: 'su1' }]);
    expect(await login()).toMatchObject({ id: 'su1' });
  });
});

describe('alerts to the other super admins', () => {
  it('nothing for a known IP and device, or for a restaurant admin', async () => {
    await login();
    h.db.userSession.findFirst.mockResolvedValue(null);
    h.db.user.findUnique.mockResolvedValue(user({ role: 'ADMIN' }));
    await login();
    expect(h.db.user.findMany).not.toHaveBeenCalled();
  });
  it('a new IP alerts the others, never the person signing in', async () => {
    h.db.userSession.findFirst.mockImplementation(async ({ where }: any) => (where.ipAddress ? null : { id: 's' }));
    await login();
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(h.db.user.findMany.mock.calls[0][0].where).toEqual({ role: 'SUPER_ADMIN', suspendedAt: null, deletedAt: null, id: { not: 'su1' } });
    expect(h.push.mock.calls[0]).toEqual(['su2', expect.objectContaining({ title: expect.stringContaining('new IP') })]);
  });
  it('break-glass always alerts and is audited with IP and user agent', async () => {
    vi.stubEnv('BREAKGLASS_EMAILS', 'boss@example.com');
    await login();
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(rows('auth.login.breakglass')).toEqual([expect.objectContaining(META)]);
  });
  it('a failing or hanging push does not block the sign-in', async () => {
    h.db.userSession.findFirst.mockRejectedValue(new Error('db'));
    h.push.mockRejectedValueOnce(new Error('push down'));
    expect(await login()).toMatchObject({ id: 'su1' });
    h.push.mockReturnValueOnce(new Promise(() => {}));
    expect(await login()).toMatchObject({ id: 'su1' });
    h.db.user.findMany.mockRejectedValueOnce(new Error('db'));
    expect(await login()).toMatchObject({ id: 'su1' });
  });
});

describe('unreadable security settings', () => {
  it('refuse a super admin, not other staff', async () => {
    h.settings.mockRejectedValue(new Error('cannot decrypt'));
    expect(await login()).toBeNull();
    expect(rows('auth.login.failed')[0].after.reason).toBe('security_settings_unreadable');
    h.db.user.findUnique.mockResolvedValue(user({ role: 'ADMIN' }));
    expect(await login()).toMatchObject({ id: 'su1' });
  });
});

describe('session check', () => {
  const { jwt, session } = authConfig.callbacks as any;
  it('a database error denies the request but keeps the cookie for the next one', async () => {
    h.active.mockRejectedValueOnce(new Error('db down'));
    const t = await jwt({ token: { uid: 'su1', sid: 'sid', role: 'SUPER_ADMIN' } });
    expect(t).toMatchObject({ uid: 'su1', sid: 'sid', unverified: true });
    expect(await session({ session: { user: {} }, token: t })).toBeNull();
    h.db.user.findUnique.mockResolvedValue({ ...user(), branchMemberships: [] });
    const again = await jwt({ token: t });
    expect(again.unverified).toBeUndefined();
    expect((await session({ session: { user: {} }, token: again })).user.id).toBe('su1');
  });
  it('refuses a login whose session could not be stored', async () => {
    h.start.mockResolvedValue(null);
    await expect(jwt({ token: {}, user: { id: 'su1' } })).rejects.toThrow(/session/);
  });
});
