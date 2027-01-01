/** Real-PostgreSQL proof that a kitchen login for one branch stays at that branch, in pages, routes, live channels and alerts. */
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as any }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

import { requireOwnedOrder } from '@/app/api/admin/orders/_helpers';
import KitchenPage from '@/app/kitchen/page';
import { GET as kitchenOrders } from '@/app/api/kitchen/orders/route';
import { authorizeRealtimeChannel } from '@/server/realtime-authz';
import { branchStaffUserIds } from '@/server/safety/staff-alert';
import { accessibleOrderScope, userCanAccessRestaurant } from '@/server/tenancy';
import { makeAccount, prisma, uid } from './fixtures';

const order = (branchId: string, customerId: string) =>
  prisma.order.create({ data: { code: `ORD-${uid()}`, branchId, customerId, status: 'RECEIVED', subtotal: 100, total: 100, paymentMethod: 'COD' } });
const kitchen = async (restaurantId: string, branchId?: string) => {
  const user = await prisma.user.create({ data: { email: `k-${uid()}@example.test`, role: 'KITCHEN' } });
  await prisma.restaurantUser.create({ data: { restaurantId, userId: user.id, role: 'KITCHEN' } });
  if (branchId) await prisma.branchUser.create({ data: { branchId, userId: user.id, role: 'KITCHEN' } });
  return user;
};
const as = (u: { id: string }) => { h.session = { user: { id: u.id, role: 'KITCHEN' } }; };
const board = async () => (await (await kitchenOrders()).json()).orders.map((o: any) => o.id).sort();

it('keeps a kitchen login at the branch chosen for it', async () => {
  const acc = await makeAccount();
  const restaurantId = acc.restaurant.id;
  await prisma.restaurant.update({ where: { id: restaurantId }, data: { status: 'ACTIVE' } });
  const first = acc.branch.id;
  const early = await kitchen(restaurantId, first); // made while there was nothing to choose
  const second = (await prisma.branch.create({ data: { restaurantId, name: 'Second', slug: `b-${uid()}`, line1: 'x', city: 'Pune', postalCode: '411001' } })).id;
  const one = await kitchen(restaurantId, second);
  const all = await kitchen(restaurantId);
  const a = await order(first, acc.customer.id);
  const b = await order(second, acc.customer.id);

  as(one);
  expect(await board()).toEqual([b.id]);
  expect((await accessibleOrderScope())!.groupChannel).toBe(`branch:${second}:orders`);
  expect((await requireOwnedOrder(a.id) as any).error.status).toBe(404);
  expect(await requireOwnedOrder(b.id)).toMatchObject({ scopeRestaurantId: restaurantId, role: 'KITCHEN' });
  expect(await userCanAccessRestaurant(one.id, restaurantId, first)).toBe(false);
  expect(await userCanAccessRestaurant(one.id, restaurantId, second)).toBe(true);
  const may = (u: { id: string }, channel: string) => authorizeRealtimeChannel({ id: u.id, role: 'KITCHEN' }, channel);
  expect(await may(one, `branch:${second}:orders`)).toBe(true);
  expect(await may(one, `order:${b.id}`)).toBe(true);
  for (const c of [`branch:${first}:orders`, `order:${a.id}`, `group:${restaurantId}:orders`]) expect(await may(one, c), c).toBe(false);

  // Two chosen branches out of three: the board opens a live channel for each of them, and only for them.
  const third = (await prisma.branch.create({ data: { restaurantId, name: 'Third', slug: `b-${uid()}`, line1: 'x', city: 'Pune', postalCode: '411001' } })).id;
  const two = await kitchen(restaurantId, second);
  await prisma.branchUser.create({ data: { branchId: third, userId: two.id, role: 'KITCHEN' } });
  as(two);
  const live = ((await KitchenPage()) as any).props.children[0].props;
  const heard = [second, third].map((id) => `branch:${id}:orders`);
  expect(heard).toContain(live.channel);
  expect([...live.channels].sort()).toEqual([...heard].sort());
  for (const c of heard) expect(await may(two, c)).toBe(true);
  expect(await may(two, `branch:${first}:orders`)).toBe(false);

  for (const u of [all, early]) {
    as(u);
    expect(await board()).toEqual([a.id, b.id].sort());
    expect(await may(u, `group:${restaurantId}:orders`)).toBe(true);
  }

  const told = await branchStaffUserIds(first);
  expect(told).toEqual(expect.arrayContaining([all.id, early.id, acc.restaurant.ownerUserId]));
  expect(told).not.toContain(one.id);
});
