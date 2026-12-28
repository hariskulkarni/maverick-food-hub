/** P1-10 — admin assign returns RiderAssignError's status instead of a 500. */
import { describe, it, expect, vi } from 'vitest';

const reassigned = vi.hoisted(() => [] as any[]);
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'su', role: 'SUPER_ADMIN' } }) }));
vi.mock('@/server/db', () => ({
  prisma: {
    order: { findUnique: async () => ({ id: 'o1', status: 'OUT_FOR_DELIVERY', branch: { restaurantId: 'A' }, assignment: { riderId: 'old' }, customer: { isTestAccount: false } }) },
    riderProfile: { findUnique: async () => ({ isOnline: true, user: { isTestAccount: false } }) },
    riderAssignment: { update: async () => ({}) },
  },
}));

vi.mock('@/app/api/admin/orders/_helpers', () => ({ requireOwnedOrderForAdmin: async () => ({ order: { id: 'o1' } }) }));
vi.mock('@/server/rider-allocator', () => {
  class RiderAssignError extends Error {
    constructor(message: string, readonly status: number, readonly code: string) {
      super(message);
    }
  }
  return {
    RiderAssignError,
    autoAssign: async (id: string) => {
      if (id === 'closed') throw new RiderAssignError('The order changed while assigning.', 409, 'conflict');
      return { riderId: 'rp1' };
    },
    assignRider: async (_o: string, riderId: string, opts: any) => {
      reassigned.push(opts);
      if (riderId === 'busy') throw new RiderAssignError('You already have 2 active deliveries (limit 2).', 409, 'at_capacity');
      return { id: 'a1', riderId };
    }
  };
});

import { POST } from '@/app/api/admin/orders/[id]/assign/route';
import { POST as reassignPost } from '@/app/api/admin/orders/[id]/reassign/route';
import { POST as autoPost } from '@/app/api/admin/orders/[id]/auto-assign/route';
const call = (riderId: string) =>
  POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ riderId }) }) as any, { params: Promise.resolve({ id: 'o1' }) });

describe('admin assign', () => {
  it('maps RiderAssignError to its status and returns the assignment otherwise', async () => {
    const r = await call('busy');
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ code: 'at_capacity' });
    expect((await call('rp1')).status).toBe(200);
  });
  it('reassign goes through the same check, and may still hand over an order on the road', async () => {
    const re = (riderId: string) => reassignPost(new Request('http://x', { method: 'POST', body: JSON.stringify({ riderId }) }) as any, { params: Promise.resolve({ id: 'o1' }) });
    const r = await re('busy');
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ reason: 'at_capacity' });
    expect((await re('rp1')).status).toBe(200);
    expect(reassigned.at(-1)).toMatchObject({ allowInFlight: true, actorId: 'su' });
  });
  it('auto-assign does the same', async () => {
    const auto = (id: string) => autoPost({} as any, { params: Promise.resolve({ id }) });
    const r = await auto('closed');
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ reason: 'conflict' });
    expect((await auto('o1')).status).toBe(200);
  });
});
