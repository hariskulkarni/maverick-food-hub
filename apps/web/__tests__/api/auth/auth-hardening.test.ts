/** Sign-in return paths, push addresses, rider applications, password checks and the demo gate. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { db, argon, audit, limited, host } = vi.hoisted(() => ({
  db: {
    restaurant: { count: vi.fn(async () => 0), findMany: vi.fn(async () => []) },
    webPushSubscription: { upsert: vi.fn(async () => ({})) },
    riderApplication: { findFirst: vi.fn(), create: vi.fn(async () => ({ id: 'new', status: 'PENDING' })), update: vi.fn() },
    user: { findUnique: vi.fn(async () => ({ id: 'u1', passwordHash: 'h', deletedAt: null, role: 'ADMIN' })) },
  },
  argon: { hash: vi.fn(async () => 'dummy'), verify: vi.fn(async () => true) },
  audit: vi.fn(async () => {}),
  limited: { on: false },
  host: { value: 'localhost' },
}));
vi.mock('@/server/db', () => ({ prisma: db }));
vi.mock('argon2', () => ({ default: argon }));
vi.mock('@/server/audit', () => ({ audit }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'u1', role: 'ADMIN' } }) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: host.value }) }));
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock('server-only', () => ({}));
vi.mock('@/app/(customer)/login/login-client', () => ({ LoginClient: () => null }));
vi.mock('@/server/http/rate-limit', () => ({
  rateLimit: vi.fn(async () => (limited.on ? { ok: false, retryAfterSec: 900, response: new Response(null, { status: 429 }) } : { ok: true })),
}));

import LoginPage from '@/app/(customer)/login/page';
import StaffPage from '@/app/(customer)/r/[slug]/staff/page';
import { GET as claimBypass } from '@/app/maintenance-bypass/route';
import { POST as subscribe } from '@/app/api/push/subscribe/route';
import { POST as riderSignup } from '@/app/api/signup/rider/route';
import { POST as changePassword } from '@/app/api/account/change-password/route';
import { POST as demoGate } from '@/app/api/demo-gate/route';
import { RIDER_AGREEMENT } from '@/lib/rider-consent';
import { passwordMatches } from '@/server/auth/password';
import { signToken } from '@/server/signed-token';
import { MAINTENANCE_BYPASS_SCOPE } from '@/server/maintenance-paths';
import { NextRequest } from 'next/server';

const post = (body: unknown) => new Request('http://x/', { method: 'POST', body: JSON.stringify(body) }) as any;

beforeEach(() => { vi.clearAllMocks(); limited.on = false; });

describe('return path after sign-in', () => {
  const next = async (v: string) => ((await LoginPage({ searchParams: Promise.resolve({ next: v }) })) as any).props.next;
  it.each(['javascript:alert(1)', 'https://example.com', '//example.com', '/\\example.com'])('drops %s', async (v) => {
    expect(await next(v)).toBeUndefined();
  });
  it('keeps a path on this site', async () => { expect(await next('/admin/orders?x=1')).toBe('/admin/orders?x=1'); });

  it('the restaurant staff link opens the full staff sign-in', async () => {
    await expect(StaffPage()).rejects.toThrow('redirect /login?role=staff');
    host.value = 'flavrly.in';
    await expect(StaffPage()).rejects.toThrow('redirect https://portal.flavrly.in/login?role=staff');
    host.value = 'localhost';
  });

  it('maintenance bypass stays on this site', async () => {
    vi.stubEnv('GATE_TOKEN_SECRET', 'test-secret');
    const t = await signToken({ scope: MAINTENANCE_BYPASS_SCOPE }, 60);
    const to = async (n: string) =>
      (await claimBypass(new NextRequest(`http://site.test/maintenance-bypass?t=${t}&next=${encodeURIComponent(n)}`, { headers: { host: 'site.test' } }))).headers.get('location');
    expect(await to('/\\example.com')).toBe('http://site.test/');
    expect(await to('/admin')).toBe('http://site.test/admin');
    vi.unstubAllEnvs();
  });
});

describe('push subscription address', () => {
  const sub = (endpoint: string) => subscribe(post({ endpoint, keys: { p256dh: 'k', auth: 'a' } }));
  it.each(['https://127.0.0.1/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com.example.com/x', 'https://example.com/push.apple.com', 'nonsense'])(
    'refuses %s', async (e) => {
      expect((await sub(e)).status).toBe(400);
      expect(db.webPushSubscription.upsert).not.toHaveBeenCalled();
    });
  it.each(['https://fcm.googleapis.com/fcm/send/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://web.push.apple.com/a', 'https://wns2-db5p.notify.windows.com/w/?token=a'])(
    'accepts %s', async (e) => { expect((await sub(e)).status).toBe(200); });
});

describe('rider application', () => {
  const apply = async (dateOfBirth = '1990-05-01', agreementVersion: string | undefined = RIDER_AGREEMENT.version) => { const r = await riderSignup(post({ name: 'Test Rider', phone: '9000000001', dateOfBirth, agreementVersion, agreementLanguage: 'te' })); return { status: r.status, body: await r.json() }; };
  it('answers the same for a new, a waiting and an approved number', async () => {
    db.riderApplication.findFirst.mockResolvedValueOnce(null);
    const fresh = await apply();
    expect(db.riderApplication.create).toHaveBeenCalledTimes(1);
    for (const status of ['PENDING', 'APPROVED']) {
      db.riderApplication.findFirst.mockResolvedValueOnce({ id: 'a', status });
      expect(await apply()).toEqual(fresh);
    }
    expect(db.riderApplication.create).toHaveBeenCalledTimes(1);
    expect(db.riderApplication.update).not.toHaveBeenCalled();
  });
  it('refuses without the current rider agreement, and stores version, time and language', async () => {
    db.riderApplication.findFirst.mockResolvedValue(null);
    expect((await apply(undefined, '')).status).toBe(400);
    expect((await apply(undefined, '2020-01-01')).status).toBe(409);
    expect(db.riderApplication.create).not.toHaveBeenCalled();
    expect((await apply()).status).toBe(200);
    const agreement = { agreementVersion: RIDER_AGREEMENT.version, agreementLanguage: 'te', agreementAt: expect.any(Date) };
    expect(db.riderApplication.create).toHaveBeenCalledWith({ data: expect.objectContaining(agreement) });
    expect(audit).toHaveBeenCalledWith('rider.consent', expect.objectContaining({ after: { kind: 'agreement', version: RIDER_AGREEMENT.version, language: 'te' } }));
  });
  it('refuses a rider under 18 and an empty date of birth', async () => {
    for (const d of ['', new Date().toISOString().slice(0, 10)]) expect((await apply(d)).status).toBe(400);
    expect(db.riderApplication.create).not.toHaveBeenCalled();
  });
});

describe('password checks', () => {
  it('does the slow hash work for an unknown account too, and never accepts it', async () => {
    expect(await passwordMatches(null, 'x')).toBe(false);
    expect(argon.verify).toHaveBeenCalledWith('dummy', 'x');
    expect(await passwordMatches('h', 'x')).toBe(true);
  });
  const body = { currentPassword: 'guess', newPassword: 'long-enough-password' };
  it('records a wrong current password', async () => {
    argon.verify.mockResolvedValueOnce(false);
    expect((await changePassword(post(body))).status).toBe(400);
    expect(audit).toHaveBeenCalledWith('auth.login.failed', expect.objectContaining({ after: { reason: 'bad_password', via: 'account.change-password' } }));
  });
  it('stops guessing the current password', async () => {
    limited.on = true;
    expect((await changePassword(post(body))).status).toBe(429);
    expect(argon.verify).not.toHaveBeenCalled();
  });
  it('limits the demo password', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    limited.on = true;
    expect((await demoGate(post({ password: 'x' }))).status).toBe(429);
    vi.unstubAllEnvs();
  });
});
