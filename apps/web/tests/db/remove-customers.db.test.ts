/** Real Postgres: removing all customers keeps staff, order records and anything unfinished, and people can register as new. */
import crypto from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import { firstOrderUsed } from '@/server/offers';
import { previewCustomerRemoval, removeCustomers } from '@/server/remove-customers';

process.env.NEXTAUTH_SECRET ||= 'fake-secret-for-tests';
afterAll(() => prisma.$disconnect());

it('removes customers only, keeps records, and the phone starts fresh', async () => {
  const id = crypto.randomUUID().slice(0, 8);
  let n = 0;
  const phone = () => `+9198${String(Date.now()).slice(-5)}${String(++n).padStart(3, '0')}`;
  const customer = (data: object = {}) => prisma.user.create({ data: { role: 'CUSTOMER', name: 'Asha', phone: phone(), ...data } });
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `rc-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `rc-${id}`, name: 'RC', ownerUserId: owner.id } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `rcb-${id}`, line1: 'x', city: 'y', postalCode: '1' } });
  const table = await prisma.restaurantTable.create({ data: { branchId: b.id, name: 'T1', capacity: 2 } });
  const order = (customerId: string, status: string) =>
    prisma.order.create({ data: { code: `RC-${crypto.randomUUID().slice(0, 8)}`, branchId: b.id, customerId, status, subtotal: 100, total: 100, paymentMethod: 'COD' } as never });

  const plain = await customer({ email: `p-${id}@test.invalid`, addresses: { create: { line1: '1 Road', city: 'Pune', postalCode: '411001' } } });
  const past = await customer({ addresses: { create: { line1: '2 Road', city: 'Pune', postalCode: '411001' } } });
  const done = await order(past.id, 'DELIVERED');
  await prisma.signupBonusGrant.create({ data: { userId: past.id, totalAmount: 50, perOrderCap: 50, remainingOrders: 1, phoneSnapshot: past.phone } });
  const cooking = await customer();
  await order(cooking.id, 'RECEIVED');
  const refund = await customer();
  await order(refund.id, 'REFUND_PENDING');
  const booked = await customer();
  await prisma.reservation.create({ data: { code: `RS-${id}`, branchId: b.id, customerId: booked.id, tableId: table.id, partySize: 2, reservedAt: new Date(Date.now() + 86_400_000) } });
  const rich = await customer();
  await prisma.wallet.create({ data: { userId: rich.id, balance: 25 } });
  const member = await customer({ restaurantMemberships: { create: { restaurantId: r.id, role: 'ADMIN' } } });
  const rider = await prisma.user.create({ data: { role: 'RIDER', phone: phone() } });

  const before = await previewCustomerRemoval();
  expect(before.total).toBe(before.remove + Object.values(before.stay).reduce((a, c) => a + c, 0));
  const out = await removeCustomers();
  expect(out).toEqual({ deleted: before.remove - before.withHistory, erased: before.withHistory, left: 0, failed: 0 });

  const get = (u: { id: string }) => prisma.user.findUnique({ where: { id: u.id } });
  expect(await get(plain)).toBeNull();
  expect(await get(past)).toMatchObject({ name: 'Deleted account', phone: null, email: null });
  expect(await prisma.address.count({ where: { userId: past.id } })).toBe(0);
  expect((await prisma.order.findUniqueOrThrow({ where: { id: done.id } })).customerId).toBe(past.id);
  expect((await prisma.signupBonusGrant.findUniqueOrThrow({ where: { userId: past.id } })).phoneSnapshot).toBeNull();
  for (const u of [cooking, refund, booked, rich, member, rider]) expect((await get(u))?.phone).toBe(u.phone);

  const again = await customer({ phone: past.phone });
  expect(await firstOrderUsed(prisma, again.id)).toBe(false);

  await removeCustomers(true);
  expect(await get(rich)).toBeNull();
  expect((await get(cooking))?.phone).toBe(cooking.phone);
  expect((await previewCustomerRemoval(true)).remove).toBe(0);
});
