/** Order watch and phone registration of the admin app: who is let in, and that each role asks only for its own. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as any, scope: null as any, app: null as any, q: [] as { model: string; op: string; args: any }[], rows: {} as Record<string, any[]> }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/tenancy', () => ({ accessibleOrderScope: async (o: any) => (o?.adminOnly ? h.scope : 'asked without adminOnly'), requireTenantAdmin: vi.fn() }));
vi.mock('@/server/db', () => ({
  prisma: new Proxy({}, {
    get: (_t, model: string) => model === '$transaction' ? (ops: any[]) => Promise.all(ops) : new Proxy({}, {
      get: (_m, op: string) => async (args: any) => {
        h.q.push({ model, op, args });
        if (model === 'userSession') return h.app;
        return op === 'findMany' ? h.rows[model] ?? [] : { id: 'd1', count: 1 };
      },
    }),
  }),
}));

import { GET } from '@/app/api/app/admin/alerts/route';
import { DELETE, POST } from '@/app/api/app/admin/alerts/device/route';

const as = (role: string) => { h.session = { sid: 's1', user: { id: 'u1', role } }; };
const get = (q = '') => GET(new Request(`http://x/api/app/admin/alerts${q}`) as any);
const post = (body: unknown) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as any);
const asked = () => h.q.map((x) => x.model).sort();
const token = 'ExponentPushToken[abc-1]';

beforeEach(() => Object.assign(h, { session: null, scope: null, app: { id: 's1' }, q: [], rows: {} }));

describe('GET alerts', () => {
  it('refuses the signed-out, kitchens, riders, customers and an admin without a restaurant', async () => {
    expect((await get()).status).toBe(401);
    for (const role of ['KITCHEN', 'RIDER', 'CUSTOMER', 'ADMIN']) {
      as(role);
      if (role !== 'ADMIN') h.scope = { branchIds: ['b1'], restaurantIds: ['r1'] };
      else h.scope = null;
      expect((await get()).status, role).toBe(403);
    }
    expect(h.q).toEqual([]);
  });

  it('a restaurant admin: every query stays inside their branches and riders, and approvals are not asked', async () => {
    as('ADMIN');
    h.scope = { branchIds: ['b1'], restaurantIds: ['r1'] };
    h.rows.order = [{ id: 'o1', code: 'FL-1', total: '450.50', placedAt: new Date(), branch: { name: 'Main' }, items: [{ quantity: 2 }, { quantity: 1 }] }];
    const res = await get();
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await res.json()).alerts).toMatchObject([{ key: 'order-o1', kind: 'order', path: '/admin/orders/o1', code: 'FL-1', amount: 450.5, items: 3 }]);
    expect(asked()).toEqual(['order', 'orderEscalation', 'reservation', 'sosAlert', 'userSession']);
    const where = (m: string) => h.q.find((x) => x.model === m)!.args.where;
    expect(where('order').branchId).toEqual({ in: ['b1'] });
    expect(where('reservation').branchId).toEqual({ in: ['b1'] });
    expect(where('orderEscalation').order.branchId).toEqual({ in: ['b1'] });
    expect(where('sosAlert').rider).toEqual({ riderType: 'DEDICATED', dedicatedRestaurantId: { in: ['r1'] } });
  });

  it('the numbers on the tabs count every unanswered order of the own branches, however old, and only when asked', async () => {
    as('ADMIN');
    h.scope = { branchIds: ['b1'], restaurantIds: ['r1'] };
    expect(await (await get()).json()).not.toHaveProperty('waiting');
    h.q = [];
    expect((await (await get('?waiting=1')).json()).waiting).toMatchObject({ approvals: 0 });
    expect(h.q.find((x) => x.op === 'count')).toMatchObject({ model: 'order', args: { where: { branchId: { in: ['b1'] }, status: 'RECEIVED' } } });
  });

  it('says a day before that the sign-in of this phone ends, and nothing in a browser or earlier', async () => {
    as('QA');
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
    const kinds = async (row: object) => { h.app = { client: 'admin-app', createdAt: ago(40), ...row }; return (await (await get()).json()).alerts.map((a: any) => a.kind); };
    expect(await kinds({ signedInAt: ago(29.5), usedAt: new Date() })).toEqual(['session']);
    expect(await kinds({ signedInAt: ago(10), usedAt: ago(6.5) })).toEqual(['session']);
    expect(await kinds({ signedInAt: ago(10), usedAt: ago(1) })).toEqual([]);
    expect(await kinds({ client: null, signedInAt: null, usedAt: null })).toEqual([]);
  });

  it('platform staff: only late orders, SOS and approvals, by capability', async () => {
    const expected: Record<string, string[]> = { SUPER_ADMIN: ['approvalRequest', 'orderEscalation', 'sosAlert'], ADMIN_ASSIST: ['orderEscalation', 'sosAlert'], DEVELOPER: [], QA: [], GUEST: [] };
    for (const [role, models] of Object.entries(expected)) {
      as(role);
      h.q = [];
      expect((await get()).status).toBe(200);
      expect(asked(), role).toEqual([...models, 'userSession']);
    }
  });

  it('bookings: a bad or very old `since` never asks for more than a day, a device of somebody else is not touched', async () => {
    as('ADMIN');
    h.scope = { branchIds: ['b1'], restaurantIds: ['r1'] };
    const since = () => +h.q.find((x) => x.model === 'reservation')!.args.where.updatedAt.gte;
    await get('?since=rubbish');
    expect(Date.now() - since()).toBeLessThan(5_000);
    h.q = [];
    await get('?since=2020-01-01T00:00:00Z&device=d9');
    expect(Date.now() - since()).toBeLessThan(24 * 3_600_000 + 5_000);
    expect(h.q.find((x) => x.model === 'staffDevice')!.args.where).toMatchObject({ id: 'd9', userId: 'u1' });
  });
});

describe('phone registration', () => {
  it('only with a live sign-in of the admin app', async () => {
    expect((await post({ token, platform: 'android' })).status).toBe(401);
    as('KITCHEN');
    expect((await post({ token, platform: 'android' })).status).toBe(403);
    as('ADMIN');
    h.app = null; // a browser session
    expect((await post({ token, platform: 'android' })).status).toBe(403);
    expect((await DELETE()).status).toBe(403);
    expect(h.q.some((x) => x.model === 'staffDevice')).toBe(false);
  });

  it('ties the token to the account and the sign-in, and refuses anything that is not an Expo token', async () => {
    as('SUPER_ADMIN');
    expect((await post({ token: 'https://evil.test', platform: 'android' })).status).toBe(400);
    expect((await post({ token, platform: 'android', off: ['everything'] })).status).toBe(400);
    const res = await post({ token, platform: 'android', lang: 'te', sound: 'siren', off: ['booking'] });
    expect(await res.json()).toEqual({ id: 'd1' });
    const up = h.q.find((x) => x.op === 'upsert')!.args;
    expect(up.where).toEqual({ token });
    expect(up.update).toMatchObject({ userId: 'u1', sessionId: 's1', lang: 'te', sound: 'siren', off: ['booking'], watchedAt: null });
  });

  it('removes only the caller\'s phone', async () => {
    as('ADMIN');
    expect((await DELETE()).status).toBe(200);
    expect(h.q.find((x) => x.op === 'deleteMany')!.args.where).toEqual({ userId: 'u1' });
  });
});
