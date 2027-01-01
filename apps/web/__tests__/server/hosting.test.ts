/** Hosting pieces: backup age, health body, alert delivery, pool size, log masking, build slots. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import pino from 'pino';

const { db, email, sms, push } = vi.hoisted(() => ({
  db: {
    $queryRawUnsafe: vi.fn(),
    platformFlag: { findUnique: vi.fn() },
    obsJobRun: { findFirst: vi.fn() },
    obsAlert: { findFirst: vi.fn() },
    user: { findMany: vi.fn() },
    restaurant: { findUnique: vi.fn() },
    branch: { findUnique: vi.fn() },
    alertDebounce: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  },
  email: vi.fn(), sms: vi.fn(), push: vi.fn(),
}));
vi.mock('@/server/db', async (orig) => ({ ...(await orig<object>()), prisma: db }));
vi.mock('@/server/notifications', () => ({ notify: { email, sms } }));
vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/push/webpush', () => ({ sendWebPush: push }));

import { judgeBackup } from '@/server/observability/backup';
import { notifySuperAdmins } from '@/server/observability/alerts';
import { sendLicenseExpiryAlert } from '@/server/alerts';
import { withPoolSize } from '@/server/db';
import { LOG_OPTIONS } from '@/server/log';
import { GET as health } from '@/app/api/system/health/route';

const now = new Date('2026-12-28T12:00:00Z');
beforeEach(() => {
  vi.clearAllMocks();
  db.user.findMany.mockResolvedValue([{ id: 'u1', email: 'admin@example.test', phone: '+910000000000' }]);
  db.alertDebounce.findUnique.mockResolvedValue(null);
  db.alertDebounce.upsert.mockResolvedValue({});
  db.alertDebounce.deleteMany.mockResolvedValue({});
  email.mockResolvedValue({ ok: false });
  sms.mockResolvedValue({ ok: false });
  push.mockResolvedValue({ sent: 0 });
});

describe('backup status', () => {
  it('judges age and result', () => {
    expect(judgeBackup({ ok: true, at: '2026-12-28T02:00:00Z' }, now)).toEqual({ status: 'ok', ageHours: 10 });
    expect(judgeBackup({ ok: false, at: '2026-12-28T02:00:00Z' }, now).status).toBe('failed');
    expect(judgeBackup({ ok: true, at: '2026-12-27T06:00:00Z' }, now)).toEqual({ status: 'stale', ageHours: 30 });
    expect(judgeBackup(null, now).status).toBe('never');
    expect(judgeBackup({ ok: false, at: null }, now).status).toBe('failed');
  });
});

describe('/api/system/health', () => {
  const call = (headers = {}) => health(new Request('http://localhost/api/system/health', { headers }) as never);
  it('a missing backup degrades it but keeps HTTP 200', async () => {
    db.$queryRawUnsafe.mockResolvedValue([1]);
    db.platformFlag.findUnique.mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'degraded' }); // no details for the public
    vi.stubEnv('INTERNAL_CRON_SECRET', 'test-secret');
    expect(await (await call({ 'x-internal-secret': 'wrong' })).json()).toEqual({ status: 'degraded' });
    expect(await (await call({ 'x-internal-secret': 'test-secret' })).json()).toMatchObject({ status: 'degraded', backup: 'never', db: 'ok' });
    vi.unstubAllEnvs();
  });
  it('on the live site, stopped jobs or an open serious alert degrade it', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DEMO_MODE', '');
    vi.stubEnv('INTERNAL_CRON_SECRET', 'test-secret');
    db.$queryRawUnsafe.mockResolvedValue([1]);
    db.platformFlag.findUnique.mockResolvedValue({ value: { ok: true, at: new Date().toISOString() } });
    const body = async () => (await call({ 'x-internal-secret': 'test-secret' })).json();
    db.obsAlert.findFirst.mockResolvedValue(null);
    db.obsJobRun.findFirst.mockResolvedValue(null);
    expect(await body()).toMatchObject({ status: 'degraded', attention: 'jobs_stopped' });
    db.obsJobRun.findFirst.mockResolvedValue({ id: 'j' });
    expect(await body()).toMatchObject({ status: 'ok', attention: null });
    db.obsAlert.findFirst.mockResolvedValue({ id: 'a' });
    expect(await body()).toMatchObject({ status: 'degraded', attention: 'critical_alert' });
    vi.unstubAllEnvs();
  });
  it('a dead database is down', async () => {
    db.$queryRawUnsafe.mockRejectedValue(new Error('x'));
    db.platformFlag.findUnique.mockRejectedValue(new Error('x'));
    const res = await call();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: 'down' });
  });
});

describe('alerts count as sent only when delivered', () => {
  const alert = { rule: 'r', ruleKey: 'r', severity: 'CRITICAL' as const, title: 't', detail: 'd', value: null, threshold: null };
  it('platform alert', async () => {
    expect(await notifySuperAdmins(alert, false)).toBe(false);
    push.mockResolvedValue({ sent: 1 });
    expect(await notifySuperAdmins(alert, false)).toBe(true);
  });
  it('licence alert is tried again after a failed delivery', async () => {
    const opts = { restaurantId: 'r1', restaurantName: 'Test', branchId: 'b1', branchName: 'Main', state: 'EXPIRED', daysLeft: -1, expiresOn: now, licenseNumber: null } as unknown as Parameters<typeof sendLicenseExpiryAlert>[0];
    expect((await sendLicenseExpiryAlert(opts)).sent).toBe(false);
    expect(db.alertDebounce.deleteMany).toHaveBeenCalledTimes(1);
    email.mockResolvedValue({ ok: true });
    expect((await sendLicenseExpiryAlert(opts)).sent).toBe(true);
    expect(db.alertDebounce.deleteMany).toHaveBeenCalledTimes(1);
  });
});

it('adds a pool size only when the URL has none', () => {
  expect(withPoolSize('postgresql://h/d?schema=public')).toBe('postgresql://h/d?schema=public&connection_limit=15');
  expect(withPoolSize('postgresql://h/d')).toBe('postgresql://h/d?connection_limit=15');
  expect(withPoolSize('postgresql://h/d?connection_limit=3')).toBe('postgresql://h/d?connection_limit=3');
  expect(withPoolSize(undefined)).toBeUndefined();
});

it('keeps phone numbers and e-mail addresses out of the logs', () => {
  let out = '';
  pino({ ...LOG_OPTIONS, level: 'info' }, { write: (s: string) => { out += s; } })
    .info({ to: '+910000000042', user: { phone: '0000000042' }, email: null }, 'x');
  expect(out).not.toMatch(/0{4}/);
  expect(JSON.parse(out)).toMatchObject({ to: '***42', user: { phone: '***42' }, email: null });
});

it('logs an error without the personal data it quotes or the request it carries', () => {
  let out = '';
  const err = Object.assign(new Error('Invalid value for asha@example.test'), { code: 'P2002', config: { headers: { authkey: 'fake-provider-key' } } });
  pino({ ...LOG_OPTIONS, level: 'info' }, { write: (s: string) => { out += s; } }).info({ err }, 'x');
  expect(out).not.toMatch(/asha|fake-provider-key/);
  expect(JSON.parse(out).err).toMatchObject({ type: 'Error', code: 'P2002', message: 'Invalid value for [EMAIL]' });
});

it('builds into the slot it is told to', async () => {
  vi.stubEnv('NEXT_DIST_DIR', '.next-b');
  // @ts-expect-error plain JS config without types
  const { default: config } = await import('../../next.config.mjs');
  expect([config.distDir, config.env.BUILD_DIST_DIR]).toEqual(['.next-b', '.next-b']);
  vi.unstubAllEnvs();
});
