/** D5: orders nobody accepted are cancelled and refunded once; an accepted order never is. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ orders: [] as any[], transition: vi.fn(), refund: vi.fn(), resolve: vi.fn() }));

vi.mock('@/server/db', () => ({
  prisma: {
    order: {
      findMany: async ({ where }: any) =>
        h.orders.filter((o) => o.status === where.status && o.placedAt <= where.placedAt.lte).map((o) => ({ ...o })),
    },
  },
}));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/orders', () => {
  class OrderTransitionError extends Error {}
  return { transitionOrder: h.transition, OrderTransitionError };
});
vi.mock('@/server/cancel-refund', () => ({ refundAfterRestaurantCancel: h.refund }));
vi.mock('@/server/escalations', async () => ({
  ...(await vi.importActual<typeof import('@/server/escalations')>('@/server/escalations')),
  resolveOrderEscalations: h.resolve,
}));

import { OrderTransitionError } from '@/server/orders';
import { cancelUnacceptedOrders } from '@/server/unaccepted-orders';

const min = 60_000;
const now = new Date('2026-12-28T12:00:00Z');
const ago = (m: number) => new Date(+now - m * min);
const order = (o: any) => ({ id: 'o1', status: 'RECEIVED', placedAt: ago(16), scheduledFor: null, statusEvents: [], branch: { hours: [] }, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.UNACCEPTED_CANCEL_MIN;
  h.refund.mockResolvedValue('STARTED');
  // Same contract as the real one: it acts only when the order is still in the status the caller read.
  h.transition.mockImplementation(async (id: string, next: string, opts: any) => {
    const o = h.orders.find((x) => x.id === id);
    if (o.status !== opts.from) throw new OrderTransitionError('moved');
    o.status = next;
  });
});

describe('cancelUnacceptedOrders', () => {
  it('cancels after 15 minutes, starts the refund, and a repeat run does nothing', async () => {
    h.orders = [order({}), order({ id: 'fresh', placedAt: ago(14) })];
    expect(await cancelUnacceptedOrders(now)).toMatchObject({ cancelled: 1, refundsStarted: 1, failed: 0 });
    expect(h.orders.map((o) => o.status)).toEqual(['CANCELLED_BY_RESTAURANT', 'RECEIVED']);
    expect(await cancelUnacceptedOrders(now)).toMatchObject({ cancelled: 0 });
    expect(h.refund).toHaveBeenCalledTimes(1);
  });

  it('an order accepted at the same moment is neither cancelled nor refunded', async () => {
    h.orders = [order({})];
    h.transition.mockImplementationOnce(async () => {
      h.orders[0].status = 'ACCEPTED';
      throw new OrderTransitionError('Order was changed concurrently; please retry.');
    });
    expect(await cancelUnacceptedOrders(now)).toMatchObject({ cancelled: 0, failed: 0 });
    expect(h.orders[0].status).toBe('ACCEPTED');
    expect(h.refund).not.toHaveBeenCalled();
  });

  it('never touches unpaid or already accepted orders', async () => {
    h.orders = [order({ status: 'PAYMENT_PENDING' }), order({ id: 'o2', status: 'ACCEPTED' })];
    await cancelUnacceptedOrders(now);
    expect(h.transition).not.toHaveBeenCalled();
  });

  it('counts from when the payment released the order, not from placement', async () => {
    h.orders = [order({ placedAt: ago(120), statusEvents: [{ createdAt: ago(5) }] })];
    expect(await cancelUnacceptedOrders(now)).toMatchObject({ cancelled: 0 });
  });

  it('a scheduled order counts from its preparation start (30 minutes before the slot)', async () => {
    h.orders = [order({ placedAt: ago(600), scheduledFor: ago(-20) })]; // preparation began 10 minutes ago
    expect(await cancelUnacceptedOrders(now)).toMatchObject({ cancelled: 0 });
    h.orders = [order({ placedAt: ago(600), scheduledFor: ago(-14) })]; // 16 minutes ago
    expect(await cancelUnacceptedOrders(now)).toMatchObject({ cancelled: 1 });
  });

  describe('while the branch is closed', () => {
    // 28 Dec 2026 is a Monday. Minutes are IST; at() is an IST time on that day (24:00 and later = Tuesday).
    const at = (hhmm: string) => { const [hr, m] = hhmm.split(':').map(Number); return new Date(Date.parse('2026-12-28T00:00:00+05:30') + (hr * 60 + m) * min); };
    const daily = (openMin: number, closeMin: number) => ({ hours: Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, openMin, closeMin })) });
    const run = async (o: any, time: string) => { h.orders = [order(o)]; return (await cancelUnacceptedOrders(at(time))).cancelled; };

    it('a pre-order for the opening slot gets its 15 minutes after opening', async () => {
      const o = { placedAt: at('8:00'), scheduledFor: at('11:00'), branch: daily(11 * 60, 23 * 60) };
      expect(await run(o, '10:46')).toBe(0);
      expect(await run(o, '11:14')).toBe(0);
      expect(await run(o, '11:15')).toBe(1);
    });
    it('overnight hours: open after midnight counts as open, the closed afternoon does not', async () => {
      const branch = daily(18 * 60, 2 * 60);
      expect(await run({ placedAt: at('24:30'), branch }, '24:45')).toBe(1);
      expect(await run({ placedAt: at('12:00'), scheduledFor: at('18:00'), branch }, '18:10')).toBe(0);
      expect(await run({ placedAt: at('12:00'), scheduledFor: at('18:00'), branch }, '18:15')).toBe(1);
    });
    it('a branch without hours is always open; one closed all week keeps the plain clock', async () => {
      expect(await run({ placedAt: at('4:00'), branch: { hours: [] } }, '4:15')).toBe(1);
      expect(await run({ placedAt: at('4:00'), branch: daily(0, 0) }, '4:15')).toBe(1);
    });
  });

  it('leaves orders older than a day to people', async () => {
    h.orders = [order({ placedAt: ago(25 * 60) })];
    expect(await cancelUnacceptedOrders(now)).toMatchObject({ cancelled: 0 });
  });

  it('one failure does not stop the others, and the wait is configurable', async () => {
    process.env.UNACCEPTED_CANCEL_MIN = '30';
    h.orders = [order({ placedAt: ago(20) }), order({ id: 'o2', placedAt: ago(40) }), order({ id: 'o3', placedAt: ago(35) })];
    h.refund.mockRejectedValueOnce(new Error('db down'));
    expect(await cancelUnacceptedOrders(now)).toMatchObject({ cancelled: 2, refundsStarted: 1, failed: 1 });
  });
});
