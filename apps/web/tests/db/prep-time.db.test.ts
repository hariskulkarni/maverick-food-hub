/** Food preparation time on real Postgres: every way to accept stores it, and only the order's own staff can move it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string } }, events: [] as { ch: string; e: any }[] }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/realtime', () => ({ publish: (ch: string, e: any) => { h.events.push({ ch, e }); } }));
vi.mock('@/server/notifications', () => ({ notify: { sms: async () => ({}), email: async () => ({}), whatsapp: async () => ({}) } }));

import { NextRequest } from 'next/server';
import { POST as transition } from '@/app/api/admin/orders/[id]/transition/route';
import { POST as prepTime } from '@/app/api/admin/orders/[id]/prep-time/route';
import { GET as kitchenBoard } from '@/app/api/kitchen/orders/route';
import { maybeAutoAccept, transitionOrder } from '@/server/orders';
import { makeAccount, prisma, uid } from './fixtures';

const MIN = 60_000;
const as = (id: string, role: string) => { h.session = { user: { id, role } }; };
const send = (route: typeof prepTime, id: string, body: unknown) =>
  route(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const read = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
const minutes = (o: { estimatedReadyAt: Date | null; acceptedAt: Date | null }) => (o.estimatedReadyAt!.getTime() - o.acceptedAt!.getTime()) / MIN;

async function setup() {
  const a = await makeAccount();
  await prisma.restaurant.update({ where: { id: a.restaurant.id }, data: { status: 'ACTIVE' } });
  const category = await prisma.category.create({ data: { branchId: a.branch.id, name: 'Mains', slug: `mains-${uid()}` } });
  const dish = await prisma.menuItem.create({ data: { branchId: a.branch.id, categoryId: category.id, name: 'Biryani', slug: `biryani-${uid()}`, price: 200, prepTimeMin: 32 } });
  const cook = await prisma.user.create({ data: { email: `cook-${uid()}@example.test`, role: 'KITCHEN' } });
  await prisma.restaurantUser.create({ data: { userId: cook.id, restaurantId: a.restaurant.id, role: 'KITCHEN' } });
  const order = (data: object = {}) =>
    prisma.order.create({
      data: {
        code: `ORD-${uid()}`, branchId: a.branch.id, customerId: a.customer.id, status: 'RECEIVED', subtotal: 200, total: 200, paymentMethod: 'COD',
        items: { create: { name: 'Biryani', quantity: 1, unitPrice: 200, menuItemId: dish.id } }, ...data,
      },
    });
  return { ...a, cook, order };
}

beforeEach(() => { h.session = null; h.events = []; });

describe('food preparation time', () => {
  it('is stored on every way to accept: suggested, chosen, automatic and by the till', async () => {
    const s = await setup();
    as(s.cook.id, 'KITCHEN');
    const [suggested, chosen, auto, till] = [await s.order(), await s.order({ fulfillmentType: 'PICKUP' }), await s.order({ fulfillmentType: 'DINE_IN' }), await s.order()];
    const board = await (await kitchenBoard()).json();
    expect(board.orders.find((o: any) => o.id === suggested.id).suggestedPrepMin).toBe(35);

    expect((await send(transition, suggested.id, { status: 'ACCEPTED' })).status).toBe(200);
    expect((await send(transition, chosen.id, { status: 'ACCEPTED', prepMinutes: 15 })).status).toBe(200);
    await prisma.restaurant.update({ where: { id: s.restaurant.id }, data: { autoAcceptOrders: true } });
    await maybeAutoAccept(auto.id, s.restaurant.id);
    await transitionOrder(till.id, 'ACCEPTED', { scopeRestaurantId: s.restaurant.id, note: 'Novaryq POS: SENT' });

    expect(minutes(await read(suggested.id))).toBe(35);
    expect(minutes(await read(chosen.id))).toBe(15);
    expect(minutes(await read(auto.id))).toBe(35);
    expect(minutes(await read(till.id))).toBe(35);
    const live = h.events.find((x) => x.ch === `order:${chosen.id}`)!.e;
    expect(live).toMatchObject({ kind: 'status', status: 'ACCEPTED', estimatedReadyAt: (await read(chosen.id)).estimatedReadyAt });
    // The next step does not restart the clock, whatever the screen sends.
    await send(transition, chosen.id, { status: 'PREPARING', prepMinutes: 60 });
    expect(minutes(await read(chosen.id))).toBe(15);
  });

  it('a scheduled order gets its time when cooking starts', async () => {
    const s = await setup();
    as(s.cook.id, 'KITCHEN');
    const o = await s.order({ scheduledFor: new Date(Date.now() + 300 * MIN) });
    await send(transition, o.id, { status: 'ACCEPTED' });
    expect((await read(o.id)).estimatedReadyAt).toBeNull();
    expect((await send(prepTime, o.id, { addMinutes: 5 })).status).toBe(409);
    await send(transition, o.id, { status: 'PREPARING', prepMinutes: 20 });
    const row = await read(o.id);
    expect((row.estimatedReadyAt!.getTime() - row.preparingAt!.getTime()) / MIN).toBe(20);
  });

  it('staff of the restaurant can add 5 or 10 minutes; nobody else can', async () => {
    const [s, other] = [await setup(), await setup()];
    const o = await s.order();
    expect((await send(prepTime, o.id, { addMinutes: 5 })).status).toBe(401);
    as(s.customer.id, 'CUSTOMER');
    expect((await send(prepTime, o.id, { addMinutes: 5 })).status).toBe(403);
    as(other.cook.id, 'KITCHEN');
    expect((await send(prepTime, o.id, { addMinutes: 5 })).status).toBe(404);
    as(s.cook.id, 'KITCHEN');
    expect((await send(prepTime, o.id, { addMinutes: 5 })).status).toBe(409); // not accepted yet
    await send(transition, o.id, { status: 'ACCEPTED', prepMinutes: 15 });
    for (const bad of [0, -5, 7, 500, '5', undefined]) expect((await send(prepTime, o.id, { addMinutes: bad })).status).toBe(400);
    expect(minutes(await read(o.id))).toBe(15);

    h.events = [];
    expect((await send(prepTime, o.id, { addMinutes: 10 })).status).toBe(200);
    const row = await read(o.id);
    expect(minutes(row)).toBe(25);
    expect(h.events.map((x) => x.ch)).toEqual(expect.arrayContaining([`order:${o.id}`, `branch:${s.branch.id}:orders`]));
    expect(h.events[0].e).toMatchObject({ kind: 'eta', readyAt: row.estimatedReadyAt!.toISOString() });
    expect(await prisma.auditLog.count({ where: { action: 'order.prep_time', entityId: o.id } })).toBe(1);

    as(s.restaurant.ownerUserId!, 'ADMIN');
    expect((await send(prepTime, o.id, { addMinutes: 5 })).status).toBe(200);
  });

  it('extends a passed time from now, stops at two hours, and refuses once ready', async () => {
    const s = await setup();
    as(s.cook.id, 'KITCHEN');
    const o = await s.order();
    await send(transition, o.id, { status: 'ACCEPTED' });
    await prisma.order.update({ where: { id: o.id }, data: { estimatedReadyAt: new Date(Date.now() - 30 * MIN) } });
    const before = Date.now();
    await send(prepTime, o.id, { addMinutes: 5 });
    expect((await read(o.id)).estimatedReadyAt!.getTime()).toBeGreaterThanOrEqual(before + 5 * MIN);
    await prisma.order.update({ where: { id: o.id }, data: { estimatedReadyAt: new Date(Date.now() + 118 * MIN) } });
    expect((await send(prepTime, o.id, { addMinutes: 5 })).status).toBe(409);
    await send(transition, o.id, { status: 'PREPARING' });
    await send(transition, o.id, { status: 'READY' });
    expect((await send(prepTime, o.id, { addMinutes: 5 })).status).toBe(409);
  });
});
