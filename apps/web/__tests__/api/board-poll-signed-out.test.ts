/**
 * The order and kitchen boards poll these routes all shift. Signed out must be a
 * 401 (the board then reloads to the login page), not a crash (500) that leaves
 * the board looking open and raises a false outage alert.
 */
import { describe, it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock('@/server/auth', () => ({ auth: h.auth }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/db', () => ({
  prisma: { restaurantUser: { findMany: async () => [] }, restaurant: { findMany: async () => [] } },
}));

import { GET as adminSnapshot } from '@/app/api/admin/orders/snapshot/route';
import { GET as kitchenOrders } from '@/app/api/kitchen/orders/route';

describe.each([['admin snapshot', adminSnapshot], ['kitchen orders', kitchenOrders]])('%s', (_name, GET) => {
  it('answers 401 when signed out', async () => {
    h.auth.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
  });

  it('answers 404 when signed in without a restaurant', async () => {
    h.auth.mockResolvedValue({ user: { id: 'u', role: 'ADMIN' } });
    expect((await GET()).status).toBe(404);
  });
});
