/** The authenticator limit is per account over all networks, and only the right password can use it up. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { db, verify, rows } = vi.hoisted(() => {
  const rows = new Map<string, any>();
  const loginLockout = {
    findUnique: async ({ where }: any) => rows.get(where.email) ?? null,
    deleteMany: async ({ where }: any) => { if (where.OR) for (const k of [...rows.keys()]) if (k === where.OR[0].email || k.startsWith(where.OR[1].email.startsWith)) rows.delete(k); return { count: 0 }; },
    upsert: async ({ where, create }: any) => { const r = rows.get(where.email); if (r) r.failures++; else rows.set(where.email, { lockedUntil: null, ...create }); return rows.get(where.email); },
    update: async ({ where, data }: any) => Object.assign(rows.get(where.email), data),
    updateMany: async ({ where, data }: any) => { const r = rows.get(where.email); if (!r || r.lockedUntil > new Date()) return { count: 0 }; Object.assign(r, data); return { count: 1 }; },
  };
  return { rows, verify: vi.fn(async () => true), db: { loginLockout, user: { findUnique: vi.fn() }, totpRecoveryCode: { updateMany: vi.fn() }, integrationCredential: { findUnique: async () => null }, $queryRaw: async () => [] } as any };
});
vi.mock('@/server/db', () => ({ prisma: db }));
vi.mock('argon2', () => ({ default: { verify, hash: async () => 'h' } }));
vi.mock('@/server/crypto', () => ({ encryptJSON: JSON.stringify, decryptJSON: JSON.parse }));
vi.mock('@/server/audit', () => ({ audit: vi.fn(async () => {}) }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-auth', () => ({ default: () => ({ handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock('next-auth/providers/credentials', () => ({ default: (c: unknown) => c }));
vi.mock('next-auth/providers/google', () => ({ default: (c: unknown) => c }));
vi.mock('@/server/auth.config', () => ({ authEdgeConfig: {} }));

import { authenticator } from 'otplib';
import { authConfig } from '@/server/auth';
import { POST as precheck } from '@/app/api/auth/staff/precheck/route';

const secret = 'JBSWY3DPEHPK3PXP';
const provider = (authConfig.providers as any[]).find((p) => p.id === 'email-password');
let net = 0;
const login = (totp: string) => provider.authorize({ email: 'a@x.com', password: 'p', totp }, { headers: new Headers({ 'x-real-ip': `192.0.2.${++net}` }) });
const wrong = () => (authenticator.check('000000', secret) ? '111111' : '000000');
const check = async () => (await precheck(new Request('http://x/', { method: 'POST', body: JSON.stringify({ email: 'a@x.com', password: 'p' }) }) as any)).json();

beforeEach(() => {
  rows.clear(); net = 0;
  verify.mockResolvedValue(true);
  db.user.updateMany = vi.fn(async () => ({ count: 1 }));
  db.user.findUnique.mockResolvedValue({ id: 'u1', email: 'a@x.com', role: 'ADMIN', passwordHash: 'h', name: null, suspendedAt: null, deletedAt: null, totpEnabledAt: new Date(), totpSecret: JSON.stringify({ s: secret }) });
});

describe('authenticator guess limit', () => {
  it('after 10 wrong codes from 10 networks even the right code is refused, and precheck says how long', async () => {
    for (let i = 0; i < 10; i++) expect(await login(wrong())).toBeNull();
    expect(await login(authenticator.generate(secret))).toBeNull();
    expect(await check()).toMatchObject({ ok: false, locked: true, retryAfterSeconds: expect.any(Number) });
    rows.get('a@x.com|totp').lockedUntil = new Date(0);
    expect(await login(authenticator.generate(secret))).toMatchObject({ id: 'u1' });
    expect(rows.has('a@x.com|totp')).toBe(false);
  });
  it('somebody without the password cannot use the limit up', async () => {
    verify.mockResolvedValue(false);
    for (let i = 0; i < 30; i++) await login(wrong());
    verify.mockResolvedValue(true);
    expect(rows.has('a@x.com|totp')).toBe(false);
    expect(await login(authenticator.generate(secret))).toMatchObject({ id: 'u1' });
  });
  it('a sign-in without a code is not a guess', async () => {
    for (let i = 0; i < 12; i++) await login('');
    expect(rows.has('a@x.com|totp')).toBe(false);
  });
});
