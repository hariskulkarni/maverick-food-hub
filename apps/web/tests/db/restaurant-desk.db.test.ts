/** Real Postgres: who the restaurant may assign, see and take back, and coupons without a limit. Only the session is stubbed. */
import { afterAll, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  delete process.env.REDIS_URL;
  return { session: null as null | { user: { id: string; role: string } } };
});
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: vi.fn(async () => undefined) } }));

import argon2 from 'argon2';
import { NextRequest } from 'next/server';
import { GET as suggest } from '@/app/api/admin/orders/[id]/suggest-riders/route';
import { POST as assign } from '@/app/api/admin/orders/[id]/assign/route';
import { GET as bookings } from '@/app/api/admin/reservations/route';
import { PATCH as changeBooking } from '@/app/api/admin/reservations/[id]/route';
import { GET as tables, POST as addTable } from '@/app/api/admin/tables/route';
import { DELETE as removeTable, PATCH as changeTable } from '@/app/api/admin/tables/[id]/route';
import { POST as addStaff } from '@/app/api/admin/onboarding/staff/route';
import { DELETE as removeStaff } from '@/app/api/admin/onboarding/staff/[userId]/route';
import { POST as addCoupon } from '@/app/api/admin/coupons/route';
import { GET as cartExtras } from '@/app/api/customer/cross-sell/cart/route';
import { getRiderMaxActiveOrders } from '@/server/platform-settings';
import { prisma, uid } from './fixtures';
import { approveAllKyc, makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

const as = (id: string, role = 'ADMIN') => void (h.session = { user: { id, role } });
const req = (body?: unknown, method = 'POST', url = 'http://localhost/x') => new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const p = <K extends string>(key: K, id: string) => ({ params: Promise.resolve({ [key]: id } as Record<K, string>) });
async function shop() {
  const s = await makeRestaurant();
  await prisma.restaurant.update({ where: { id: s.restaurant.id }, data: { status: 'ACTIVE' } });
  return s;
}
afterAll(() => prisma.$disconnect());

it('the assign list leaves out a rider who is full, and the refusal speaks to the staff', async () => {
  const s = await shop();
  const [free, full] = [await makeRider(), await makeRider()];
  for (const r of [free, full]) await approveAllKyc(r.profile.id);
  for (let i = 0; i < (await getRiderMaxActiveOrders()); i++) {
    const { order } = await makeOrder(s.branch.id);
    await makeAssignment({ orderId: order.id, riderId: full.profile.id, status: 'ACCEPTED' });
  }
  const { order } = await makeOrder(s.branch.id, { paymentMethod: 'RAZORPAY' });
  as(s.owner.id);
  const ids = ((await (await suggest(req(undefined, 'GET'), p('id', order.id))).json()) as { riderId: string }[]).map((r) => r.riderId);
  expect(ids).toContain(free.profile.id);
  expect(ids).not.toContain(full.profile.id);
  const refused = await assign(req({ riderId: full.profile.id }), p('id', order.id));
  expect(refused.status).toBe(409);
  expect((await refused.json()).error).toMatch(/^This rider already has/);
});

it('tables of every branch are listed, added and changed, and never those of another restaurant', async () => {
  const [mine, other] = [await shop(), await shop()];
  const second = await prisma.branch.create({ data: { restaurantId: mine.restaurant.id, slug: `b-${uid()}`, name: 'Second', line1: 'x', city: 'Pune', postalCode: '411001' } });
  const foreign = await prisma.restaurantTable.create({ data: { branchId: other.branch.id, name: 'T1', capacity: 4 } });
  as(mine.owner.id);
  const add = (branchId?: string) => addTable(req({ name: 'T1', capacity: 4, branchId }));
  expect((await add()).status).toBe(200);
  const inSecond = await add(second.id); // the same name is free in another branch
  expect(inSecond.status).toBe(200);
  expect((await add(second.id)).status).toBe(409);
  expect((await add(other.branch.id)).status).toBe(404);
  const list = (await (await tables()).json()).tables as { branchId: string }[];
  expect(list.map((t) => t.branchId)).toEqual([mine.branch.id, second.id]);
  const { id } = await inSecond.json();
  expect((await changeTable(req({ capacity: 6 }, 'PATCH'), p('id', id))).status).toBe(200);
  expect((await changeTable(req({ capacity: 6 }, 'PATCH'), p('id', foreign.id))).status).toBe(404);
  expect((await removeTable(req(undefined, 'DELETE'), p('id', foreign.id))).status).toBe(404);
});

it('bookings of every branch are listed and can be handled, and never those of another restaurant', async () => {
  const [mine, other] = [await shop(), await shop()];
  const second = await prisma.branch.create({ data: { restaurantId: mine.restaurant.id, slug: `b-${uid()}`, name: 'Second', line1: 'x', city: 'Pune', postalCode: '411001' } });
  const book = async (branchId: string) => {
    const table = await prisma.restaurantTable.create({ data: { branchId, name: 'T1', capacity: 4 } });
    const guest = await prisma.user.create({ data: { role: 'CUSTOMER', email: `g-${uid()}@example.test` } });
    return prisma.reservation.create({ data: { code: `R-${uid()}`, branchId, tableId: table.id, customerId: guest.id, partySize: 2, reservedAt: new Date(Date.now() + 86_400_000), durationMin: 90 } });
  };
  const [a, b, foreign] = [await book(mine.branch.id), await book(second.id), await book(other.branch.id)];
  as(mine.owner.id);
  const { reservations } = await (await bookings(req(undefined, 'GET'))).json();
  expect(reservations.map((r: { id: string; branch: { name: string } }) => [r.id, r.branch.name]).sort()).toEqual([[a.id, 'Main'], [b.id, 'Second']].sort());
  expect((await changeBooking(req({ action: 'confirm' }, 'PATCH'), p('id', b.id))).status).toBe(200);
  expect((await changeBooking(req({ action: 'confirm' }, 'PATCH'), p('id', foreign.id))).status).toBe(404);
});

it('a person removed from the team gets access back at the same restaurant, and at no other', async () => {
  const [mine, other] = [await shop(), await shop()];
  const email = `cook-${uid()}@example.test`;
  const add = async (s: typeof mine, more = {}) => {
    as(s.owner.id);
    const res = await addStaff(req({ name: 'Cook', email, role: 'KITCHEN', ...more }));
    return { status: res.status, body: await res.json() };
  };
  const first = await add(mine);
  expect(first.status).toBe(201);
  const userId = first.body.staff.id as string;
  expect((await add(mine)).status).toBe(409); // still on the team
  expect((await removeStaff(req(undefined, 'DELETE'), p('userId', userId))).status).toBe(200);
  expect((await add(other)).status).toBe(409); // never moved to another restaurant

  await prisma.user.update({ where: { id: userId }, data: { suspendedAt: new Date() } });
  expect((await add(mine)).status).toBe(409);
  await prisma.user.update({ where: { id: userId }, data: { suspendedAt: null } });

  const back = await add(mine, { name: 'Head cook', branchId: mine.branch.id });
  expect(back).toMatchObject({ status: 201, body: { staff: { id: userId, name: 'Head cook', role: 'KITCHEN' } } });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { restaurantMemberships: true, branchMemberships: true } });
  expect(user).toMatchObject({ name: 'Head cook', mustChangePassword: true, restaurantMemberships: [{ restaurantId: mine.restaurant.id }], branchMemberships: [{ branchId: mine.branch.id }] });
  expect(await argon2.verify(user.passwordHash!, back.body.tempPassword)).toBe(true);

  // Removed here, but working elsewhere: not touched.
  as(mine.owner.id);
  await removeStaff(req(undefined, 'DELETE'), p('userId', userId));
  await prisma.restaurantUser.create({ data: { restaurantId: other.restaurant.id, userId, role: 'KITCHEN' } });
  expect((await add(mine)).status).toBe(409);
  expect(await prisma.restaurantUser.count({ where: { userId, restaurantId: mine.restaurant.id } })).toBe(0);
});

it('a coupon may have no total limit; without an answer it is 1000', async () => {
  const s = await shop();
  as(s.owner.id);
  const limit = async (more = {}) => {
    const code = `L${uid().toUpperCase()}`;
    expect((await addCoupon(req({ code, flatOff: 10, ...more }))).status).toBeLessThan(300);
    return (await prisma.coupon.findUniqueOrThrow({ where: { code } })).usageLimit;
  };
  expect([await limit({ usageLimit: null }), await limit(), await limit({ usageLimit: 5 })]).toEqual([null, 1000, 5]);
});

it('a cart suggestion tells which kind it is', async () => {
  const s = await shop();
  const c = await prisma.category.create({ data: { branchId: s.branch.id, name: 'Main', slug: `c-${uid()}` } });
  const dish = (name: string) => prisma.menuItem.create({ data: { branchId: s.branch.id, categoryId: c.id, name, slug: `i-${uid()}`, price: 100 } });
  const [curry, lassi] = [await dish('Curry'), await dish('Lassi')];
  await prisma.crossSell.create({ data: { parentItemId: curry.id, suggestedItemId: lassi.id, kind: 'add_drink' } });
  as('a-customer', 'CUSTOMER');
  const { suggestions } = await (await cartExtras(req(undefined, 'GET', `http://localhost/x?branchId=${s.branch.id}&items=${curry.id}`))).json();
  expect(suggestions).toMatchObject([{ kind: 'add_drink', suggestedItem: { name: 'Lassi' } }]);
});
