/** The staff app's routes for people and the system: super admins only, nothing secret, large lists in steps. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  calls: [] as { model: string; op: string; args: any }[],
  rows: {} as Record<string, any>,
  sec: {} as Record<string, unknown>,
}));
vi.mock('@/server/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }));
vi.mock('@/server/2fa', async (real) => ({ ...(await real<object>()), getPlatformSecurity: async () => h.sec }));
vi.mock('@/server/otp', () => ({ getOtpMode: async () => 'production', otpDemoAllowed: () => false }));
vi.mock('@/server/data-retention', () => ({ dataRetentionEnabled: async () => false, previewDataRetention: async () => [{ key: 'k', label: 'Old rows', days: 90, deletesRow: true, due: 3 }] }));
vi.mock('@/server/observability/backup', () => ({ backupHealth: async () => ({ status: 'never', ageHours: null }) }));
vi.mock('@/server/db', () => ({
  prisma: new Proxy({}, {
    get: (_t, model: string) => model === '$queryRawUnsafe' ? async () => [] : new Proxy({}, {
      get: (_m, op: string) => async (args: any) => {
        h.calls.push({ model, op, args });
        if (`${model}.${op}` in h.rows) return h.rows[`${model}.${op}`];
        return op === 'findMany' || op === 'groupBy' ? [] : op === 'count' ? 0 : null;
      },
    }),
  }),
}));

import { GET as users } from '@/app/api/app/admin/people/users/route';
import { GET as audit } from '@/app/api/app/admin/system/audit/route';
import { GET as security } from '@/app/api/app/admin/system/security/route';
import { GET as health } from '@/app/api/app/admin/system/health/route';
import { GET as novaryq } from '@/app/api/app/admin/system/novaryq/route';

const ask = (q = '') => new NextRequest(`http://x/api${q}`);
const find = (model: string, op: string) => h.calls.find((c) => c.model === model && c.op === op)?.args;
const routes: [string, () => Promise<Response>][] = [
  ['users', () => users(ask())], ['audit', () => audit(ask())], ['security', () => security()], ['health', () => health()], ['novaryq', () => novaryq(ask())],
];

beforeEach(() => { h.calls.length = 0; h.rows = {}; h.sec = {}; h.user = { id: 'u1', role: 'SUPER_ADMIN' }; });

describe.each(routes)('%s', (_name, call) => {
  it('lets only a super admin in, and keeps the answer out of caches', async () => {
    h.user = null;
    expect((await call()).status).toBe(401);
    for (const role of ['ADMIN_ASSIST', 'DEVELOPER', 'QA', 'GUEST', 'ADMIN', 'KITCHEN', 'RIDER', 'CUSTOMER']) {
      h.user = { id: 'u1', role };
      expect((await call()).status, role).toBe(403);
    }
    expect(h.calls).toEqual([]);
    h.user = { id: 'u1', role: 'SUPER_ADMIN' };
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('people', () => {
  it('asks only for the columns of the list, in steps, with the filters of the page', async () => {
    h.rows['user.groupBy'] = [{ role: 'CUSTOMER', _count: 7 }, { role: 'RIDER', _count: 2 }];
    h.rows['user.count'] = 3;
    const body = await (await users(ask('?role=rider&state=suspended&period=7d&q=ravi&take=100'))).json();
    expect(body).toMatchObject({ users: [], matching: 3, total: 9, byRole: { CUSTOMER: 7, RIDER: 2 } });
    const args = find('user', 'findMany');
    expect(Object.keys(args.select).sort()).toEqual(['_count', 'createdAt', 'deletedAt', 'email', 'id', 'name', 'phone', 'role', 'suspendedAt']);
    expect(args.take).toBe(100);
    expect(args.where).toMatchObject({ role: 'RIDER', suspendedAt: { not: null }, deletedAt: null });
    expect(args.where.OR).toHaveLength(3);
  });
  it('sends 50 when nothing else was asked, and ignores an unknown role', async () => {
    await users(ask('?role=ROOT'));
    expect(find('user', 'findMany')).toMatchObject({ take: 50, where: {} });
  });
});

describe('audit log', () => {
  it('filters by whole Indian days and leaves out a day that does not exist', async () => {
    await audit(ask('?action=user.update&from=2026-12-31&to=2026-02-30&take=150'));
    const { where, take } = find('auditLog', 'findMany');
    expect(take).toBe(150);
    expect(where.action).toBe('user.update');
    expect(where.createdAt.gte.toISOString()).toBe('2026-12-30T18:30:00.000Z');
    expect(where.createdAt.lte).toBeUndefined();
  });
});

describe('security', () => {
  it('says that the authenticator is on, never its secret', async () => {
    h.sec = { totpSecret: 'hidden-one', totpPending: 'hidden-two', allowlist: ['203.0.113.4'], lockoutMinutes: 30 };
    h.rows['auditLog.findMany'] = [{ id: 'a1', createdAt: new Date(0), action: 'auth.login.locked', actorId: null, after: { email: 'x@example.com' }, ipAddress: null }];
    const text = await (await security()).text();
    expect(text).not.toContain('hidden');
    expect(JSON.parse(text)).toMatchObject({ totpEnabled: true, allowlist: ['203.0.113.4'], lockoutMinutes: 30, otpDemo: false, retentionOn: false, recentFailures: [{ id: 'a1', reason: 'locked_out', who: 'x@example.com', ip: '—' }] });
  });
});

describe('novaryq', () => {
  it('only reads', async () => {
    const body = await (await novaryq(ask('?view=on&q=combo'))).json();
    expect(body).toMatchObject({ rows: [], problems: [], total: 0 });
    expect(typeof body.flagOn).toBe('boolean');
    expect(h.calls.every((c) => ['findMany', 'count', 'groupBy'].includes(c.op))).toBe(true);
  });
});
