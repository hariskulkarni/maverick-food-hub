/**
 * Lead item 2: the password-login lockout is persisted (LoginLockout rows), so
 * a deploy/restart or another PM2 instance does not reset it; success clears it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const rows = new Map<string, any>();
const db = vi.hoisted(() => ({
  loginLockout: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock('@/server/db', () => ({ prisma: db }));

beforeEach(() => {
  rows.clear();
  vi.resetModules();
  db.loginLockout.findUnique.mockImplementation(async ({ where }: any) => rows.get(where.email) ?? null);
  db.loginLockout.upsert.mockImplementation(async ({ where, create, update }: any) => {
    const cur = rows.get(where.email);
    const next = cur ? { ...cur, failures: cur.failures + update.failures.increment } : { ...create };
    rows.set(where.email, next);
    return next;
  });
  db.loginLockout.update.mockImplementation(async ({ where, data }: any) => {
    rows.set(where.email, { ...rows.get(where.email), ...data });
  });
  db.loginLockout.deleteMany.mockImplementation(async ({ where }: any) => {
    if (!where.OR) { // expired failure window
      const row = rows.get(where.email);
      if (row && row.firstFailureAt < where.firstFailureAt.lt) rows.delete(where.email);
      return { count: 0 };
    }
    const [exact, prefix] = [where.OR[0].email, where.OR[1].email.startsWith];
    for (const k of [...rows.keys()]) if (k === exact || k.startsWith(prefix)) rows.delete(k);
    return { count: 1 };
  });
});

describe('persistent login lockout', () => {
  it('locks after 5 failures and survives a module reload (restart)', async () => {
    let m = await import('@/server/2fa');
    for (let i = 0; i < 5; i++) await m.recordLoginFailure('a@x.com', 15);
    expect(await m.isLockedOut('a@x.com')).toBe(true);
    vi.resetModules();
    m = await import('@/server/2fa');
    expect(await m.isLockedOut('a@x.com')).toBe(true);
    const left = await m.lockoutRemainingMs('a@x.com');
    expect(left).toBeGreaterThan(14 * 60_000);
    expect(left).toBeLessThanOrEqual(15 * 60_000);
  });
  it('parallel failures are all counted', async () => {
    const m = await import('@/server/2fa');
    await Promise.all(Array.from({ length: 5 }, () => m.recordLoginFailure('p@x.com', 15)));
    expect(await m.isLockedOut('p@x.com')).toBe(true);
  });
  it('failures older than the window are forgotten', async () => {
    const m = await import('@/server/2fa');
    rows.set('o@x.com', { email: 'o@x.com', failures: 4, firstFailureAt: new Date(Date.now() - 11 * 60_000), lockedUntil: null });
    await m.recordLoginFailure('o@x.com', 15);
    expect(rows.get('o@x.com').failures).toBe(1);
    expect(await m.isLockedOut('o@x.com')).toBe(false);
  });
  it('4 failures do not lock; success clears the counter', async () => {
    const m = await import('@/server/2fa');
    for (let i = 0; i < 4; i++) await m.recordLoginFailure('b@x.com', 15);
    expect(await m.isLockedOut('b@x.com')).toBe(false);
    await m.recordLoginSuccess('b@x.com');
    expect(rows.has('b@x.com')).toBe(false);
  });
  it('failures from one IP do not lock the owner out on another; success clears every IP', async () => {
    const m = await import('@/server/2fa');
    for (let i = 0; i < 5; i++) await m.recordLoginFailure('e@x.com', 15, '192.0.2.1');
    expect(await m.isLockedOut('e@x.com', '192.0.2.1')).toBe(true);
    expect(await m.isLockedOut('e@x.com', '192.0.2.2')).toBe(false);
    await m.recordLoginSuccess('e@x.com');
    expect(rows.size).toBe(0);
  });
  it('guessing spread over many IPs still locks the account', async () => {
    const m = await import('@/server/2fa');
    for (let i = 0; i < 50; i++) await m.recordLoginFailure('f@x.com', 15, `192.0.2.${i}`);
    expect(await m.isLockedOut('f@x.com', '198.51.100.7')).toBe(true);
  });
  it('one IPv6 /64 is one network', async () => {
    const m = await import('@/server/2fa');
    for (let i = 1; i <= 5; i++) await m.recordLoginFailure('g@x.com', 15, `2001:db8:1:2::${i}`);
    expect(await m.isLockedOut('g@x.com', '2001:db8:1:2::ff')).toBe(true);
    expect(await m.isLockedOut('g@x.com', '2001:db8:1:3::1')).toBe(false);
  });
  it('a break-glass email skips the email-wide counter but not the per-IP one', async () => {
    vi.stubEnv('BREAKGLASS_EMAILS', 'glass@x.com');
    const m = await import('@/server/2fa');
    for (let i = 0; i < 50; i++) await m.recordLoginFailure('glass@x.com', 15, `192.0.2.${i}`);
    expect(await m.isLockedOut('glass@x.com', '198.51.100.7')).toBe(false);
    for (let i = 0; i < 5; i++) await m.recordLoginFailure('glass@x.com', 15, '198.51.100.7');
    expect(await m.isLockedOut('glass@x.com', '198.51.100.7')).toBe(true);
    for (let i = 0; i < 5; i++) await m.recordLoginFailure('glass@x.com', 15);
    expect(await m.isLockedOut('glass@x.com')).toBe(true);
    vi.unstubAllEnvs();
  });
  it('an expired lockout no longer blocks', async () => {
    const m = await import('@/server/2fa');
    rows.set('c@x.com', { email: 'c@x.com', failures: 5, firstFailureAt: new Date(Date.now() - 3600_000), lockedUntil: new Date(Date.now() - 1000) });
    expect(await m.isLockedOut('c@x.com')).toBe(false);
  });
  it('a DB error fails open (never locks everyone out on a blip)', async () => {
    const m = await import('@/server/2fa');
    db.loginLockout.findUnique.mockRejectedValueOnce(new Error('db down'));
    expect(await m.isLockedOut('d@x.com')).toBe(false);
  });
});
