/** Real-PostgreSQL proof of "Order again" and of a reservation being cancelled only once. */
import { expect, it } from 'vitest';
import { prisma } from '@/server/db';
import { buildReorder } from '@/server/reorder';
import { cancelReservation } from '@/server/reservations';
import { makeOrder, makeRestaurant } from './rider-fixtures';

it('rebuilds an order at today\'s prices, without free gifts, and names what is gone', async () => {
  const { branch } = await makeRestaurant();
  const cat = await prisma.category.create({ data: { branchId: branch.id, name: 'Mains', slug: 'mains' } });
  const item = (name: string, extra: object = {}) =>
    prisma.menuItem.create({ data: { branchId: branch.id, categoryId: cat.id, name, slug: name.toLowerCase(), price: 100, ...extra } });
  const plain = await item('Dal');
  const sized = await item('Biryani', { variants: { create: [{ name: 'Half', price: 150 }, { name: 'Full', price: 260 }] } });
  const gone = await item('Kheer', { isAvailable: false });
  const combo = await prisma.combo.create({ data: { branchId: branch.id, name: 'Lunch', slug: 'lunch', price: 220, items: { create: [{ menuItemId: plain.id, quantity: 1 }, { menuItemId: sized.id, quantity: 1 }] } } });
  const { order, customer } = await makeOrder(branch.id);
  const line = { orderId: order.id, quantity: 1, unitPrice: 1 };
  await prisma.orderItem.createMany({
    data: [
      { ...line, name: 'Dal', menuItemId: plain.id, quantity: 2, notes: 'less salt' },
      { ...line, name: 'Dal', menuItemId: plain.id, unitPrice: 0, isFreebie: true },
      { ...line, name: 'Biryani', menuItemId: sized.id, selectedVariantName: 'Full' },
      { ...line, name: 'Biryani old size', menuItemId: sized.id, selectedVariantName: 'Jumbo' },
      { ...line, name: 'Kheer', menuItemId: gone.id },
      { ...line, name: 'Lunch', comboId: combo.id },
    ],
  });

  const r = await buildReorder(order.id, customer.id);
  expect(r!.lines.map((l) => [l.name, l.kind, l.quantity, l.unitPrice, l.variantName ?? null, l.notes ?? null]).sort()).toEqual([
    ['Biryani', 'item', 1, 260, 'Full', null],
    ['Dal', 'item', 2, 100, null, 'less salt'],
    ['Lunch', 'combo', 1, 220, null, null],
  ]);
  expect(r!.skipped.sort()).toEqual(['Biryani old size', 'Kheer']);
  expect(await buildReorder(order.id, 'someone-else')).toBeNull();
});

it('cancels a reservation once and never one that is finished', async () => {
  const { branch } = await makeRestaurant();
  const { customer } = await makeOrder(branch.id);
  const table = await prisma.restaurantTable.create({ data: { branchId: branch.id, name: 'T1', capacity: 4 } });
  const booking = (status: 'CONFIRMED' | 'COMPLETED') =>
    prisma.reservation.create({ data: { branchId: branch.id, customerId: customer.id, tableId: table.id, partySize: 2, reservedAt: new Date(), code: `RSV-${status}`, status } });
  const live = await booking('CONFIRMED');
  const both = await Promise.allSettled([cancelReservation(live.id, 'a', 'first'), cancelReservation(live.id, 'b', 'second')]);
  expect(both.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  const done = await booking('COMPLETED');
  await expect(cancelReservation(done.id, 'a')).rejects.toThrow('COMPLETED');
});
