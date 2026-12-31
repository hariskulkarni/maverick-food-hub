/** Orders waiting for a rider on the live map: only the caller's branches, and nothing about the customer. */
import { it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock('@/server/db', () => ({ prisma: { order: { findMany: h.findMany } } }));
import { loadWaitingOrders } from '@/server/waiting-orders';

it('asks for the given branches only, even when there are none, and selects no customer data', async () => {
  h.findMany.mockResolvedValue([
    { id: 'o1', code: 'T-1', branch: { name: 'B', latitude: 16.3, longitude: 80.4 }, address: null },
  ]);
  expect(await loadWaitingOrders(['b1'])).toEqual([{ id: 'o1', code: 'T-1', branchName: 'B', pickup: { lat: 16.3, lng: 80.4 }, drop: null }]);
  await loadWaitingOrders([]);
  await loadWaitingOrders();
  const [one, none, all] = h.findMany.mock.calls.map(([args]) => args);
  expect(one.where.branchId).toEqual({ in: ['b1'] });
  expect(none.where.branchId).toEqual({ in: [] });
  expect(all.where.branchId).toBeUndefined();
  expect(Object.keys(one.select)).toEqual(['id', 'code', 'branch', 'address']);
  expect(one.select.address.select).toEqual({ latitude: true, longitude: true });
});
