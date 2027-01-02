/** The staff app's home, board and order routes on real Postgres: right figures, and nothing of another restaurant. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string } } }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/realtime', () => ({ publish: () => {} }));

import { NextRequest } from 'next/server';
import { GET as home } from '@/app/api/app/admin/home/route';
import { GET as homeMore } from '@/app/api/app/admin/home/more/route';
import { GET as around } from '@/app/api/app/admin/orders/route';
import { GET as detail } from '@/app/api/app/admin/orders/[id]/route';
import { pauseBranch } from '@/server/branch-pause';
import { makeAccount, prisma, uid } from './fixtures';

const as = (id: string, role: string) => { h.session = { user: { id, role } }; };
const getHome = (q = '') => home(new NextRequest(`http://localhost/x${q}`));
const getMore = (q = '') => homeMore(new NextRequest(`http://localhost/x${q}`));
const getOrder = (id: string) => detail(new NextRequest('http://localhost/x'), { params: Promise.resolve({ id }) });

async function setup() {
  const a = await makeAccount();
  const order = (data: object = {}) => prisma.order.create({
    data: {
      code: `ORD-${uid()}`, branchId: a.branch.id, customerId: a.customer.id, status: 'RECEIVED', subtotal: 200, total: 200, paymentMethod: 'COD',
      items: { create: { name: 'Biryani', quantity: 1, unitPrice: 200 } }, ...data,
    },
  });
  return { ...a, owner: a.restaurant.ownerUserId!, order };
}

beforeEach(() => { h.session = null; });

describe('staff app: the restaurant’s day', () => {
  it('refuses strangers, customers and kitchen logins', async () => {
    const s = await setup();
    const o = await s.order();
    const all = () => Promise.all([getHome(), getMore(), around(), getOrder(o.id)].map(async (r) => (await r).status));
    expect(await all()).toEqual([401, 401, 401, 401]);
    as(s.customer.id, 'CUSTOMER');
    expect(await all()).toEqual([403, 403, 403, 403]);
    const cook = await prisma.user.create({ data: { email: `cook-${uid()}@example.test`, role: 'KITCHEN' } });
    await prisma.restaurantUser.create({ data: { userId: cook.id, restaurantId: s.restaurant.id, role: 'KITCHEN' } });
    as(cook.id, 'KITCHEN');
    expect(await all()).toEqual([403, 403, 403, 403]);
  });

  it('home counts waiting and late orders of the own branches only', async () => {
    const [s, other] = [await setup(), await setup()];
    await s.order();
    await s.order({ status: 'PREPARING', estimatedReadyAt: new Date(Date.now() - 60_000) });
    await s.order({ status: 'PREPARING', estimatedReadyAt: new Date(Date.now() + 600_000) });
    await s.order({ status: 'READY', estimatedReadyAt: new Date(Date.now() - 60_000) });
    await other.order();
    as(s.owner, 'ADMIN');
    const body = await (await getHome()).json();
    expect(body.kpi).toMatchObject({ todayOrders: 4, todayRevenue: 800, pending: 1, late: 1, avgOrderValue: 200 });
    expect(body.sales).toHaveLength(14);
    expect((await (await getHome(`?branchId=${s.branch.id}`)).json()).kpi).toEqual(body.kpi);
    expect((await getHome(`?branchId=${other.branch.id}`)).status).toBe(404);
  });

  it('the lower half of home holds the own sales and menu changes only', async () => {
    const [s, other] = [await setup(), await setup()];
    await s.order();
    await other.order({ items: { create: { name: 'Foreign dish', quantity: 9, unitPrice: 1 } } });
    for (const x of [s, other]) await prisma.auditLog.create({ data: { restaurantId: x.restaurant.id, action: 'menu.price.change', entityType: 'MenuItem' } });
    as(s.owner, 'ADMIN');
    const body = await (await getMore()).json();
    expect(body.sellers).toEqual([{ name: 'Biryani', qty: 1 }]);
    expect(body.mix).toEqual([{ method: 'COD', count: 1, revenue: 200 }]);
    expect(body.peak.reduce((n: number, h: { count: number }) => n + h.count, 0)).toBe(1);
    expect(body.changes).toEqual([expect.objectContaining({ text: 'Your team changed a price' })]);
    expect((await getMore(`?branchId=${other.branch.id}`)).status).toBe(404);
  });

  it('shows a pause with the words the customer reads', async () => {
    const s = await setup();
    await pauseBranch(s.branch.id, 30, 'Too busy');
    as(s.owner, 'ADMIN');
    const body = await (await around()).json();
    expect(body.branches).toEqual([expect.objectContaining({ id: s.branch.id, state: 'paused', paused: true, reason: 'Too busy', customerSees: expect.stringContaining('Back at') })]);
    expect(body.channel).toBe(`group:${s.restaurant.id}:orders`);
  });

  it('opens the own order, and answers another restaurant’s like an unknown one', async () => {
    const [s, other] = [await setup(), await setup()];
    const [mine, theirs] = [await s.order({ deliveryOtp: '4321' }), await other.order()];
    as(s.owner, 'ADMIN');
    const r = await getOrder(mine.id);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({ id: mine.id, items: [{ name: 'Biryani' }], feedback: null });
    expect(body).not.toHaveProperty('deliveryOtp');
    const [foreign, unknown] = [await getOrder(theirs.id), await getOrder(`none-${uid()}`)];
    expect([foreign.status, await foreign.json()]).toEqual([404, await unknown.json()]);
  });
});
