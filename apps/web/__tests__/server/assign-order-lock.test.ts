/** Staff may deliver or cancel an order while it is being given to a rider: the locked status decides. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ locked: 'READY', prev: null as any, writes: [] as string[], load: {} as Record<string, number>, cod: [] as string[] }));
vi.mock('@/server/realtime', () => ({ publish: () => {} }));
vi.mock('@/server/log', () => ({ log: { error: () => {}, warn: () => {} } }));
vi.mock('@/server/payouts', () => ({ computeBasePayout: async () => ({ payout: 50, baseAmount: 40 }) }));
vi.mock('@/server/rider-eligibility', () => ({ checkRiderEligibility: async () => ({ ok: true }) }));
vi.mock('@/server/rider-cod', () => ({ ensureCodCollection: async (_tx: any, _o: string, r: string) => { m.cod.push(r); } }));
vi.mock('@/server/rider-push', () => ({ sendOrderLostPush: async () => {}, sendAssignmentPush: async () => {} }));
vi.mock('@/server/dispatch/events', () => ({ recordOrderEvent: async () => true }));
vi.mock('@/app/api/rider/batch-invitations/_helpers', () => ({ requireRider: async () => ({ ok: true, rider: { profileId: 'r2', userId: 'u2' } }) }));
vi.mock('@/server/db', () => {
  const inv = { id: 'i1', riderId: 'r2', orderId: 'o1', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000), extraEarnings: 5 };
  const order = () => ({ id: 'o1', status: 'READY', assignment: m.prev, branch: { restaurant: {} }, customer: { isTestAccount: false } });
  const tx = {
    $queryRaw: async () => [{ status: m.locked }],
    batchInvitation: { findUnique: async () => inv, update: async () => { m.writes.push('invitation'); }, updateMany: async () => ({ count: 0 }) },
    riderAssignment: {
      findUnique: async () => null,
      findUniqueOrThrow: async () => ({ id: 'a1' }),
      create: async () => { m.writes.push('assignment'); return { id: 'a1' }; },
      updateMany: async () => { m.writes.push('assignment'); return { count: 1 }; },
    },
    riderProfile: {
      update: async ({ where }: any) => { m.load[where.id] = 1; },
      updateMany: async ({ where }: any) => { m.load[where.id] = -1; },
    },
  };
  return {
    prisma: {
      order: { findUnique: async () => order(), findUniqueOrThrow: async () => order() },
      batchInvitation: { findUnique: async () => inv },
      riderPreferences: { findUnique: async () => null },
      $transaction: async (fn: any) => fn(tx),
    },
  };
});

import { assignRider } from '@/server/rider-allocator';
import { POST as acceptBatch } from '@/app/api/rider/batch-invitations/[id]/accept/route';

const accept = () => acceptBatch({} as any, { params: Promise.resolve({ id: 'i1' }) });
beforeEach(() => Object.assign(m, { locked: 'READY', prev: null, writes: [], load: {}, cod: [] }));

describe('giving an order to a rider', () => {
  it.each(['DELIVERED', 'CANCELLED_BY_RESTAURANT'])('writes nothing once the order is %s', async (s) => {
    m.locked = s;
    await expect(assignRider('o1', 'r2')).rejects.toMatchObject({ status: 409, code: 'conflict' });
    await expect(assignRider('o1', 'r2', { allowInFlight: true })).rejects.toMatchObject({ status: 409 });
    expect((await accept()).status).toBe(409);
    expect(m.writes).toEqual([]);
  });
  it('assigns and accepts a batch while the order is still READY', async () => {
    await assignRider('o1', 'r2');
    expect((await accept()).status).toBe(200);
    expect(m.writes).toEqual(['assignment', 'invitation', 'assignment']);
  });
  it('a hand-over moves the load slot and the COD record to the new rider', async () => {
    m.prev = { id: 'a1', riderId: 'r1', status: 'PICKED_UP' };
    await assignRider('o1', 'r2', { allowInFlight: true });
    expect(m.load).toEqual({ r1: -1, r2: 1 });
    expect(m.cod).toEqual(['r2']);
  });
});
