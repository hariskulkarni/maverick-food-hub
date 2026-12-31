/**
 * H4 — the order live-location (GPS trail) route must scope EVERY role, not just
 * CUSTOMER. Previously any admin/kitchen/rider at any tenant could read any
 * order's 200-point GPS trail by id.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let session: any;
let order: any;
let restaurant: any;

vi.mock('@/server/auth', () => ({ auth: async () => session }));
vi.mock('@/server/tenancy', () => ({ currentRestaurant: async () => restaurant }));
vi.mock('@/server/db', () => ({
  prisma: {
    order: { findUnique: async () => order },
    deliveryLocationPing: { findMany: async () => [{ lat: 16.1, lng: 80.1 }] }
  }
}));

import { GET } from '@/app/api/orders/[id]/location/route';

const get = () => GET({} as any, { params: Promise.resolve({ id: 'o1' }) });

beforeEach(() => {
  session = { user: { id: 'cust1', role: 'CUSTOMER' } };
  restaurant = { id: 'A' };
  order = {
    id: 'o1', customerId: 'cust1', status: 'OUT_FOR_DELIVERY',
    branch: { restaurantId: 'A' },
    assignment: { rider: { userId: 'rider1', currentLat: 16.3, currentLng: 80.4 } }
  };
});

describe('H4: order location scope', () => {
  it('401 unauthenticated', async () => { session = null; expect((await get()).status).toBe(401); });
  it('403 customer non-owner', async () => { session = { user: { id: 'x', role: 'CUSTOMER' } }; expect((await get()).status).toBe(403); });
  it('200 owning customer', async () => { expect((await get()).status).toBe(200); });
  it('403 rider not assigned', async () => { session = { user: { id: 'other', role: 'RIDER' } }; expect((await get()).status).toBe(403); });
  it('200 assigned rider', async () => { session = { user: { id: 'rider1', role: 'RIDER' } }; expect((await get()).status).toBe(200); });
  it('403 admin of another tenant', async () => { session = { user: { id: 'a', role: 'ADMIN' } }; restaurant = { id: 'B' }; expect((await get()).status).toBe(403); });
  it('200 admin of the same tenant', async () => { session = { user: { id: 'a', role: 'ADMIN' } }; restaurant = { id: 'A' }; expect((await get()).status).toBe(200); });
  it('the customer sees the rider only while the rider is on the order', async () => {
    expect((await (await get()).json()).rider).toEqual({ lat: 16.3, lng: 80.4 });
    for (const status of ['DELIVERED', 'CANCELLED_BY_RESTAURANT', 'REFUNDED', 'PREPARING']) {
      order.status = status;
      expect(await (await get()).json()).toEqual({ rider: null });
    }
  });
  it('the customer gets only the latest point, staff and the rider also get the trail', async () => {
    expect(await (await get()).json()).toEqual({ rider: { lat: 16.3, lng: 80.4 } });
    const withTrail = { rider: { lat: 16.3, lng: 80.4 }, trail: [{ lat: 16.1, lng: 80.1 }] };
    for (const user of [{ id: 'a', role: 'ADMIN' }, { id: 'k', role: 'KITCHEN' }, { id: 's', role: 'SUPER_ADMIN' }, { id: 'rider1', role: 'RIDER' }]) {
      session = { user };
      expect(await (await get()).json()).toEqual(withTrail);
    }
    session = { user: { id: 'a', role: 'ADMIN' } };
    order.status = 'DELIVERED';
    expect(await (await get()).json()).toEqual({ rider: null, trail: [] });
  });
  it('200 super-admin any tenant', async () => { session = { user: { id: 's', role: 'SUPER_ADMIN' } }; restaurant = null; expect((await get()).status).toBe(200); });
});
