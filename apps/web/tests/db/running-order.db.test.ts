/** Real-PostgreSQL proof of which order the bar on the shop pages shows, and to whom. */
import { expect, it } from 'vitest';
import type { OrderStatus } from '@prisma/client';
import { prisma } from '@/server/db';
import { runningOrder } from '@/server/running-order';
import { makeOrder, makeRestaurant } from './rider-fixtures';

const HOUR = 3_600_000;

it('shows a customer their own newest running order, never a finished, stale or foreign one, and never the code', async () => {
  const { branch } = await makeRestaurant();
  const { order, customer } = await makeOrder(branch.id);
  const { order: foreign, customer: other } = await makeOrder(branch.id);
  const set = (data: object, id = order.id) => prisma.order.update({ where: { id }, data });
  await set({ status: 'PREPARING', placedAt: new Date(), deliveryOtp: '4821' });
  await set({ status: 'PREPARING', placedAt: new Date() }, foreign.id);

  expect(await runningOrder(customer.id)).toMatchObject({ id: order.id, status: 'PREPARING', needsCode: false, more: false });
  expect((await runningOrder(other.id))!.id).toBe(foreign.id);
  expect(await runningOrder('nobody')).toBeNull();

  await set({ status: 'RIDER_REACHED_CUSTOMER' });
  const atDoor = await runningOrder(customer.id);
  expect(atDoor!.needsCode).toBe(true);
  expect(JSON.stringify(atDoor)).not.toContain('4821');

  for (const status of ['DELIVERED', 'DELIVERY_FAILED', 'CANCELLED_BY_CUSTOMER', 'REFUND_PENDING', 'REFUNDED'] as OrderStatus[]) {
    await set({ status });
    expect(await runningOrder(customer.id), status).toBeNull();
  }

  await set({ status: 'PREPARING', placedAt: new Date(Date.now() - 13 * HOUR) });
  expect(await runningOrder(customer.id)).toBeNull();
  await set({ scheduledFor: new Date(Date.now() + 2 * HOUR) });
  expect((await runningOrder(customer.id))!.id).toBe(order.id);

  await set({ customerId: customer.id }, foreign.id);
  expect(await runningOrder(customer.id)).toMatchObject({ id: foreign.id, more: true });
});
