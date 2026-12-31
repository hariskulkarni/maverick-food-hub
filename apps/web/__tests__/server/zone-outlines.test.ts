/** The zone layer of the live maps: a restaurant gets the areas of its own branches only. */
import { expect, it, vi } from 'vitest';
const findMany = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock('@/server/db', () => ({ prisma: { deliveryZone: { findMany } } }));
import { loadZoneOutlines } from '@/server/live-fleet';

it('limits the zones to the given branches, also when there are none', async () => {
  await loadZoneOutlines(['b1']);
  await loadZoneOutlines([]);
  expect(findMany.mock.calls.map(([q]) => q.where)).toEqual([['b1'], []].map((ids) => ({ isActive: true, type: { not: 'PINCODE' }, branchId: { in: ids } })));
});
