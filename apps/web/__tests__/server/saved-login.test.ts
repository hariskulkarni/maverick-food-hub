/** Saved login of the Flavrly Admin app: using it up, reuse, limits and gates. Every way to end it: tests/db/saved-login.db.test.ts. */
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rows: [] as any[], user: {} as any, sec: {} as any, rate: true, audits: [] as any[], alerts: 0, auth: null as any }));
vi.mock('@/server/audit', () => ({ audit: async (action: string, x: any) => { h.audits.push([action, x]); } }));
vi.mock('@/server/auth/signin-alert', () => ({ alertSuperAdminSignIn: async () => { h.alerts++; } }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => (h.rate ? { ok: true } : { ok: false, response: new Response(null, { status: 429 }) }) }));
vi.mock('@/server/2fa', async (orig) => ({ ...(await orig<typeof import('@/server/2fa')>()), getPlatformSecurity: async () => { if (!h.sec) throw new Error('unreadable'); return h.sec; } }));
vi.mock('@/server/db', () => {
  const fits = (r: any, where: any): boolean => Object.entries(where).every(([k, v]: any) => (k === 'OR' ? v.some((w: any) => fits(r, w)) : v && typeof v === 'object' && 'not' in v ? r[k] !== v.not : v instanceof Date ? +r[k] === +v : r[k] === v));
  const find = ({ where, include }: any) => { const r = h.rows.find((x) => fits(x, where)); return r ? { ...r, ...(include ? { user: h.user } : {}) } : null; };
  const change = ({ where, data }: any) => { const all = h.rows.filter((x) => fits(x, where)); all.forEach((x) => Object.assign(x, data)); return { count: all.length }; };
  const db: any = {
    user: { findUnique: async () => h.user, updateMany: async () => ({ count: 0 }) },
    userSession: {
      findUnique: async (a: any) => find(a), findFirst: async (a: any) => find(a), update: async (a: any) => change(a), updateMany: async (a: any) => change(a),
      create: async ({ data }: any) => { const r = { id: `s${h.rows.length + 1}`, createdAt: new Date(), revokedAt: null, revokedReason: null, ...data }; h.rows.push(r); return r; },
    },
    $queryRaw: async () => [],
  };
  db.$transaction = (f: any) => f(db);
  return { prisma: db };
});
vi.mock('next-auth', () => ({ default: () => ({ handlers: {}, auth: async () => h.auth, signIn: vi.fn(), signOut: vi.fn() }), CredentialsSignin: class extends Error { code = 'credentials'; } }));
vi.mock('next-auth/providers/credentials', () => ({ default: (c: unknown) => c }));
vi.mock('next-auth/providers/google', () => ({ default: (c: unknown) => c }));

import { authConfig } from '@/server/auth';
import { DELETE, PATCH, POST } from '@/app/api/app/admin/saved-login/route';
import { enableSavedLogin, endSavedLogin, exchangeSavedLogin } from '@/server/saved-login';
import { appSessionEnd, isSessionActive } from '@/server/sessions';

const DAY = 86_400_000;
const T = (x: string) => x.repeat(43);
const sha = (x: string) => createHash('sha256').update(x).digest('hex');
const meta = { ipAddress: '203.0.113.7', userAgent: 'FlavrlyAdmin/1.0.0 (Android 15; Phone)' };
const ago = (days: number) => new Date(Date.now() - days * DAY);
const use = (token: string, next: string) => exchangeSavedLogin(T(token), T(next), meta);
const live = () => h.rows.filter((r) => !r.revokedAt);

beforeEach(() => {
  const at = ago(1);
  Object.assign(h, {
    rows: [{ id: 's1', userId: 'u', client: 'admin-app', createdAt: at, signedInAt: at, usedAt: at, savedHash: sha(T('a')), revokedAt: null, revokedReason: null }],
    user: { id: 'u', name: 'N', email: 'a@example.test', role: 'ADMIN', totpEnabledAt: ago(90), suspendedAt: null, deletedAt: null, mustChangePassword: false, currentSessionId: null, branchMemberships: [] },
    sec: {}, rate: true, audits: [], alerts: 0, auth: null,
  });
  delete process.env.BREAKGLASS_EMAILS;
});

describe('using it', () => {
  it('gives a new session, uses the token up and keeps the day of the full sign-in', async () => {
    const signedInAt = h.rows[0].signedInAt;
    expect(await use('a', 'b')).toEqual({ ok: true, user: { id: 'u', name: 'N', email: 'a@example.test', sid: 's2' } });
    expect(h.rows[0].revokedReason).toBe('renewed');
    expect(live()).toMatchObject([{ id: 's2', client: 'admin-app', signedInAt, savedHash: sha(T('b')) }]);
    expect(await use('b', 'c')).toMatchObject({ ok: true });
    expect(JSON.stringify([h.rows, h.audits])).not.toMatch(/a{43}|b{43}|c{43}/);
  });

  it('the same question again, after a lost answer, gives the same session', async () => {
    await use('a', 'b');
    expect(await use('a', 'b')).toMatchObject({ ok: true, user: { sid: 's2' } });
    expect(live()).toHaveLength(1);
  });

  it('an old token with another partner ends the saved login, however old it is', async () => {
    await use('a', 'b');
    await use('b', 'c');
    expect(await use('a', 'x')).toEqual({ ok: false, code: 'ended' });
    expect(live()).toEqual([]);
    expect(await use('c', 'd')).toEqual({ ok: false, code: 'ended' });
    expect(h.audits.some(([a, x]) => a === 'auth.login.failed' && x.after.reason === 'saved_login_reused')).toBe(true);
  });

  it('a token of an earlier sign-in does not touch the phone of today', async () => {
    await use('a', 'b');
    Object.assign(h.rows[1], { revokedAt: new Date(), revokedReason: 'superseded' });
    h.rows.push({ ...h.rows[1], id: 's9', signedInAt: new Date(), savedHash: sha(T('z')), revokedAt: null, revokedReason: null });
    expect(await use('a', 'x')).toEqual({ ok: false, code: 'ended' });
    expect(live().map((r) => r.id)).toEqual(['s9']);
  });

  it('unknown, malformed and identical tokens are refused', async () => {
    for (const [a, b] of [[T('q'), T('b')], ['short', T('b')], [T('a'), 'short'], [T('a'), T('a')], ['', '']]) expect(await exchangeSavedLogin(a, b, meta)).toEqual({ ok: false, code: 'ended' });
    expect(live()).toHaveLength(1);
  });
});

describe('limits', () => {
  it('30 days after the full sign-in, whatever the use, and 7 days without use', async () => {
    Object.assign(h.rows[0], { signedInAt: ago(29.9), usedAt: new Date() });
    expect(await use('a', 'b')).toMatchObject({ ok: true });
    Object.assign(h.rows[1], { signedInAt: ago(30.1) });
    expect(await use('b', 'c')).toEqual({ ok: false, code: 'ended' });
  });
  it('7 days without use', async () => {
    Object.assign(h.rows[0], { signedInAt: ago(8), usedAt: ago(7.1) });
    expect(await use('a', 'b')).toEqual({ ok: false, code: 'ended' });
    expect(live()).toEqual([]);
  });
  it('the session itself obeys the same end, so the order watch cannot stretch it', async () => {
    expect(await isSessionActive('u', 's1')).toBe(true);
    Object.assign(h.rows[0], { signedInAt: ago(8), usedAt: ago(7.1), lastSeenAt: new Date() });
    expect(await isSessionActive('u', 's1')).toBe(false);
    Object.assign(h.rows[0], { signedInAt: ago(30.1), usedAt: new Date() });
    expect(await isSessionActive('u', 's1')).toBe(false);
    expect(+appSessionEnd({ createdAt: new Date(0), signedInAt: null, usedAt: null })).toBe(7 * DAY);
  });
});

describe('the gates of the sign-in', () => {
  it.each([
    ['suspended', { suspendedAt: new Date() }], ['closed', { deletedAt: new Date() }], ['another role', { role: 'KITCHEN' }], ['must change password', { mustChangePassword: true }],
    ['no authenticator', { totpEnabledAt: null }], ['a new authenticator since', { totpEnabledAt: new Date() }],
  ])('%s: ended', async (_n, change) => {
    Object.assign(h.user, change);
    expect(await use('a', 'b')).toEqual({ ok: false, code: 'ended' });
    expect(live()).toEqual([]);
  });

  it('an emergency account gets none, and loses one it had', async () => {
    process.env.BREAKGLASS_EMAILS = 'a@example.test';
    expect(await enableSavedLogin('s1', T('n'), meta)).toBe(false);
    expect(await use('a', 'b')).toEqual({ ok: false, code: 'ended' });
  });

  it('a super admin outside the allowed networks, or with unreadable settings, is refused but keeps it', async () => {
    h.user.role = 'SUPER_ADMIN';
    for (const sec of [{ allowlist: ['198.51.100.1'] }, null]) {
      h.sec = sec;
      expect(await use('a', 'b')).toEqual({ ok: false, code: 'network' });
    }
    expect(h.alerts).toBe(0);
    h.sec = { allowlist: ['203.0.113.7'] };
    expect(await use('a', 'b')).toMatchObject({ ok: true });
    expect(h.alerts).toBe(1);
  });
});

describe('making and ending it', () => {
  it('only for a live session of the app that began with a full sign-in', async () => {
    expect(await enableSavedLogin('s1', T('n'), meta)).toBe(true);
    expect(h.rows[0].savedHash).toBe(sha(T('n')));
    for (const change of [{ client: null }, { client: 'admin-app', signedInAt: null }, { signedInAt: ago(1), revokedAt: new Date() }]) {
      Object.assign(h.rows[0], change);
      expect(await enableSavedLogin('s1', T('m'), meta)).toBe(false);
    }
  });
  it('the token ends it without a session', async () => {
    await endSavedLogin(T('a'), meta);
    expect(h.rows[0].revokedReason).toBe('logout');
    expect(await use('a', 'b')).toEqual({ ok: false, code: 'ended' });
  });
});

describe('the sign-in provider', () => {
  const provider = () => (authConfig.providers as any[]).find((p) => p.id === 'saved-login');
  const req = { headers: new Headers({ 'user-agent': meta.userAgent }) };
  it('hands its own session to the cookie and starts no second one', async () => {
    const user = await provider().authorize({ token: T('a'), next: T('b') }, req);
    const token = await (authConfig.callbacks!.jwt as any)({ token: {}, user, account: { provider: 'saved-login' } });
    expect(token).toMatchObject({ uid: 'u', sid: 's2', role: 'ADMIN' });
    expect(live()).toHaveLength(1);
  });
  it('says why not', async () => {
    await expect(provider().authorize({ token: T('q'), next: T('b') }, req)).rejects.toMatchObject({ code: 'ended' });
    h.rate = false;
    await expect(provider().authorize({ token: T('a'), next: T('b') }, req)).rejects.toMatchObject({ code: 'later' });
    expect(live()).toHaveLength(1);
  });
});

describe('/api/app/admin/saved-login', () => {
  const ask = (method: string, body?: unknown) => new Request('http://x', { method, body: JSON.stringify(body ?? {}) }) as any;
  it('needs a session, except to end one by its token', async () => {
    expect((await POST(ask('POST', { token: T('n') }))).status).toBe(401);
    expect((await PATCH()).status).toBe(401);
    expect((await DELETE(ask('DELETE'))).status).toBe(401);
    expect((await DELETE(ask('DELETE', { token: T('a') }))).status).toBe(200);
    expect(live()).toEqual([]);
  });
  it('POST makes it, PATCH moves the 7 days, DELETE ends it and keeps the session', async () => {
    h.auth = { sid: 's1', user: { id: 'u', role: 'ADMIN' } };
    expect((await POST(ask('POST', { token: 'x' }))).status).toBe(400);
    expect((await POST(ask('POST', { token: T('n') }))).status).toBe(200);
    h.rows[0].usedAt = ago(6);
    const now = await (await PATCH()).json();
    expect(now.saved).toBe(true);
    expect(Date.parse(now.endsAt) - Date.now()).toBeGreaterThan(6.9 * DAY);
    expect((await DELETE(ask('DELETE'))).status).toBe(200);
    expect(live()).toMatchObject([{ id: 's1', savedHash: null }]);
    h.rate = false;
    expect((await POST(ask('POST', { token: T('n') }))).status).toBe(429);
  });
});
