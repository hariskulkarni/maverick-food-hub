/** Unaccepted assignments move on; a ready order without a rider reaches the restaurant. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  unaccepted: [] as any[], waiting: [] as any[], order: null as any, tried: [] as any[], next: null as any,
  released: true, eligible: true, claimed: new Set<string>(), auto: [] as any[], pushes: [] as any[],
}));
vi.mock('@/server/db', () => ({
  prisma: {
    riderAssignment: {
      // Honours the filters, order and limit the watchdog relies on.
      findMany: async ({ where, orderBy, take }: any) =>
        m.unaccepted
          .filter((a) => where.order.status.in.includes(a.order.status))
          .filter((a) => a.assignedAt < where.assignedAt.lt && (!where.assignedAt.gt || a.assignedAt > where.assignedAt.gt))
          .sort((a, b) => (a.assignedAt - b.assignedAt) * (orderBy.assignedAt === 'asc' ? 1 : -1))
          .slice(0, take),
    },
    order: { findMany: async () => m.waiting, findUnique: async () => m.order },
    orderEvent: { findMany: async () => m.tried },
    alertDebounce: {
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }: any) => {
        const { Prisma } = await import('@prisma/client');
        const k = `${data.entityId}:${data.kind}`;
        if (m.claimed.has(k)) throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });
        m.claimed.add(k);
      },
    },
    $transaction: async (fn: any) => fn({}),
  },
}));
vi.mock('@/server/log', () => ({ log: { error: () => {}, warn: () => {} } }));
vi.mock('@/server/realtime', () => ({ publish: () => {} }));
vi.mock('@/server/rider-allocator', () => ({
  RiderAssignError: class extends Error {},
  autoAssign: async (id: string, opts: any) => { m.auto.push(opts); return m.next; },
  suggestRiders: async () => [{ riderId: 'r9' }],
}));
vi.mock('@/server/rider-assignment-release', () => ({ releaseAssignmentBeforePickup: async () => m.released }));
vi.mock('@/server/rider-eligibility', () => ({ checkRiderEligibility: async () => ({ ok: m.eligible }) }));
vi.mock('@/server/rider-push', () => ({ notifyRidersOfNewOrder: async () => {} }));
vi.mock('@/server/safety/staff-alert', () => ({
  branchStaffUserIds: async () => ['staff1'],
  pushToStaff: async (_ids: string[], p: any) => { m.pushes.push(p.title); return { targets: 1, sent: 1 }; },
}));

import { alertIfNoRider, runAssignmentWatchdog } from '@/server/dispatch/watchdog';

const order = (status = 'READY') => ({ id: 'o1', code: 'T-1', branchId: 'b1', status, branch: { restaurantId: 'rest1' } });

const minsAgo = (n: number) => new Date(Date.now() - n * 60_000);

beforeEach(() => {
  Object.assign(m, { unaccepted: [], waiting: [], tried: [], next: null, released: true, eligible: true, auto: [], pushes: [] });
  m.claimed.clear();
  m.order = { ...order(), assignment: null, fulfillmentType: 'DELIVERY' };
});

describe('assignment watchdog', () => {
  it('reassigns, skipping every rider who already had the order', async () => {
    m.unaccepted = [{ id: 'a1', riderId: 'r2', assignedAt: minsAgo(10), order: order() }];
    m.tried = [{ riderId: 'r1' }, { riderId: 'r2' }];
    m.next = { riderId: 'r3' };
    expect(await runAssignmentWatchdog()).toMatchObject({ reassigned: 1, released: 0 });
    expect(m.auto[0]).toMatchObject({ excludeRiderIds: ['r2', 'r1', 'r2'], onlyIfUnaccepted: true, source: 'SYSTEM' });
    expect(m.pushes).toEqual([]);
  });
  it('with nobody left, releases the order and tells the restaurant', async () => {
    m.unaccepted = [{ id: 'a1', riderId: 'r2', assignedAt: minsAgo(10), order: order() }];
    expect(await runAssignmentWatchdog()).toMatchObject({ released: 1 });
    expect(m.pushes).toEqual(['Rider did not accept: T-1']);
  });
  it('never moves an order that is already on the road, only alerts', async () => {
    m.unaccepted = [{ id: 'a1', riderId: 'r2', assignedAt: minsAgo(10), order: order('OUT_FOR_DELIVERY') }];
    expect(await runAssignmentWatchdog()).toMatchObject({ alerted: 1, reassigned: 0, released: 0 });
    expect(m.auto).toEqual([]);
  });
  it('leaves days-old assignments alone', async () => {
    m.unaccepted = [
      { id: 'a1', riderId: 'r2', assignedAt: minsAgo(13 * 60), order: order() },
      { id: 'a2', riderId: 'r2', assignedAt: minsAgo(3 * 24 * 60), order: order('OUT_FOR_DELIVERY') },
    ];
    expect(await runAssignmentWatchdog()).toEqual({ reassigned: 0, released: 0, skipped: 0, alerted: 0 });
    expect(m.auto).toEqual([]);
    expect(m.pushes).toEqual([]);
  });
  it('50 older on-the-road rows do not block an order that still needs a rider', async () => {
    m.unaccepted = Array.from({ length: 50 }, (_, i) => ({ id: `road${i}`, riderId: 'r2', assignedAt: minsAgo(60 + i), order: { ...order('OUT_FOR_DELIVERY'), id: `road${i}` } }));
    m.unaccepted.push({ id: 'a1', riderId: 'r2', assignedAt: minsAgo(10), order: order() });
    m.next = { riderId: 'r3' };
    expect(await runAssignmentWatchdog()).toMatchObject({ reassigned: 1 });
  });
  it('alerts once per window for a ready order without a rider', async () => {
    m.waiting = [order()];
    expect(await runAssignmentWatchdog()).toMatchObject({ alerted: 1 });
    expect(await runAssignmentWatchdog()).toMatchObject({ alerted: 0 });
  });
  it('at food ready, alerts only when no rider is eligible', async () => {
    expect(await alertIfNoRider('o1')).toBe(false);
    m.eligible = false;
    expect(await alertIfNoRider('o1')).toBe(true);
    expect(m.pushes).toEqual(['No rider available: T-1']);
  });
});
