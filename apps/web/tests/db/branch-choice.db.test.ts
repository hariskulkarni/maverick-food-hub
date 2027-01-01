/** A customer chooses between the branches of one restaurant: what may be chosen, what is refused, and no mixed order. */
import { expect, it, vi } from 'vitest';

vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => null) }));

import { PaymentMethod } from '@prisma/client';
import { mappedAddress, prisma, uid } from './fixtures';
import { loadRestaurantPageData } from '@/app/(customer)/r/[slug]/page-data';
import { resolveBranchForSlug } from '@/app/api/r/[slug]/reservations/_helpers';
import { quoteCart } from '@/server/checkout-quote';
import { placeOrder } from '@/server/orders';

async function restaurant() {
  const id = uid();
  return prisma.restaurant.create({ data: { slug: `r${id}`, name: `R ${id}`, status: 'ACTIVE', owner: { create: { email: `o-${id}@example.test`, role: 'ADMIN' } } } });
}
async function branchOf(restaurantId: string, name: string, dish: object | null = {}) {
  const id = uid();
  const b = await prisma.branch.create({ data: { restaurantId, name, slug: `b${id}`, line1: `${name} road`, city: 'Pune', postalCode: '411001', latitude: 12.9, longitude: 77.6 } });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'All', slug: `c${id}` } });
  const d = dish && (await prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name: `${name} dish`, slug: `d${id}`, price: 200, ...dish } }));
  return { id: b.id, dish: d?.id ?? '' };
}
const movedTo = (path: string) => ({ digest: expect.stringContaining(`;${path};`) });

it('one branch to order from: no chooser, and the branch of today', async () => {
  const r = await restaurant();
  const only = await branchOf(r.id, 'Main');
  await branchOf(r.id, 'Empty', null);
  await branchOf(r.id, 'Sold out', { isAvailable: false });
  await branchOf(r.id, 'No price', { price: 0 });
  const page = await loadRestaurantPageData(r.slug);
  expect(page.branch.id).toBe(only.id);
  expect(page.branches).toEqual([]);
  const quote = await quoteCart({ branchId: only.id, items: [{ menuItemId: only.dish, quantity: 1 }], listOffers: true, customerId: null, address: null });
  expect(quote).toMatchObject({ branchName: null });
});

it('two branches: the older one until the customer chooses, and then its menu, hours and tables', async () => {
  const r = await restaurant();
  const a = await branchOf(r.id, 'A');
  const b = await branchOf(r.id, 'B');
  const first = await loadRestaurantPageData(r.slug);
  expect(first.branch.id).toBe(a.id);
  expect(first.branches.map((x) => x.id)).toEqual([a.id, b.id]);
  const second = await loadRestaurantPageData(r.slug, `?branch=${b.id}`);
  expect(second.branch.id).toBe(b.id);
  expect(second.categories.flatMap((c: any) => c.menuItems.map((m: any) => m.id))).toEqual([b.dish]);
  expect((await resolveBranchForSlug(r.slug))?.branchId).toBe(a.id);
  expect((await resolveBranchForSlug(r.slug, b.id))?.branchId).toBe(b.id);
  const quote = await quoteCart({ branchId: b.id, items: [{ menuItemId: b.dish, quantity: 1 }], listOffers: true, customerId: null, address: null });
  expect(quote).toMatchObject({ branchName: 'B, B road, Pune' });
});

it('refuses a branch of another restaurant and a paused one, and keeps the rest of the link', async () => {
  const r = await restaurant();
  await branchOf(r.id, 'A');
  const paused = await branchOf(r.id, 'B');
  await prisma.branch.update({ where: { id: paused.id }, data: { isActive: false } });
  const other = await branchOf((await restaurant()).id, 'Other');
  for (const id of [paused.id, other.id, 'gone']) {
    await expect(loadRestaurantPageData(r.slug, `?code=SAVE&branch=${id}`)).rejects.toMatchObject(movedTo(`/r/${r.slug}?code=SAVE`));
    expect(await resolveBranchForSlug(r.slug, id)).toBeNull();
  }
});

it('never takes the dishes of two branches in one order', async () => {
  const r = await restaurant();
  const a = await branchOf(r.id, 'A');
  const b = await branchOf(r.id, 'B');
  const customer = await prisma.user.create({ data: { email: `c-${uid()}@example.test`, role: 'CUSTOMER' } });
  const addressId = await mappedAddress(customer.id);
  const order = (branchId: string, dishes: string[]) =>
    placeOrder({ branchId, customerId: customer.id, addressId, paymentMethod: PaymentMethod.COD, items: dishes.map((menuItemId) => ({ menuItemId, quantity: 1 })) });
  const items = [a.dish, b.dish].map((menuItemId) => ({ menuItemId, quantity: 1 }));
  expect(await quoteCart({ branchId: a.id, items, customerId: null, address: null })).toMatchObject({ line: 1, error: expect.any(String) });
  await expect(order(a.id, [a.dish, b.dish])).rejects.toThrow('Item not found for this branch');
  expect(await prisma.order.count({ where: { customerId: customer.id } })).toBe(0);
  expect((await order(b.id, [b.dish])).order.branchId).toBe(b.id);
});
