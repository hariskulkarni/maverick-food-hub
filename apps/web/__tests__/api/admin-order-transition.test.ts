/**
 * P0-3 / P1-11: the staff transition route only accepts operational targets,
 * and a restaurant cancellation hands the order to the automatic refund (proved in tests/db/rzp-cancel-refund.test.ts).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  order: { status: 'RECEIVED', fulfillmentType: 'DELIVERY' } as any,
  role: 'ADMIN' as string,
  refund: vi.fn(),
  transitionOrder: vi.fn(),
  orderUpdate: vi.fn(),
}));

vi.mock('@/app/api/admin/orders/_helpers', () => ({
  requireOwnedOrder: async () => ({ session: { user: { id: 'u1', role: 'ADMIN' } }, scopeRestaurantId: 'A', role: h.role }),
  orderScopeWhere: (id: string, r: string) => ({ id, branch: { restaurantId: r } }),
}));
vi.mock('@/server/orders', () => {
  class OrderTransitionError extends Error {}
  return { transitionOrder: h.transitionOrder, OrderTransitionError };
});
vi.mock('@/server/cancel-refund', () => ({ refundAfterRestaurantCancel: h.refund }));
vi.mock('@/server/db', () => ({
  prisma: {
    order: {
      findFirst: async () => h.order,
      update: h.orderUpdate,
      findUniqueOrThrow: async () => ({ id: 'o1', code: 'C1', status: 'REFUND_PENDING' }),
    },
  },
}));

import { POST } from '@/app/api/admin/orders/[id]/transition/route';

const call = (status: string, note?: string) =>
  POST({ json: async () => ({ status, note }) } as any, { params: Promise.resolve({ id: 'o1' }) });

beforeEach(() => {
  vi.clearAllMocks();
  h.order = { status: 'RECEIVED', fulfillmentType: 'DELIVERY' };
  h.role = 'ADMIN';
  h.refund.mockResolvedValue('NONE');
  h.transitionOrder.mockImplementation(async (_id: string, next: string) => ({ id: 'o1', code: 'C1', status: next, customer: { passwordHash: 'x' } }));
});

describe('staff transition allow-list', () => {
  it.each(['REFUND_PENDING', 'REFUNDED', 'REFUND_INITIATED', 'CANCELLED', 'CANCELLED_BY_ADMIN', 'RIDER_ASSIGNED', 'PAYMENT_FAILED'])(
    'refuses %s without touching the order', async (target) => {
      h.order = { status: 'CANCELLED_BY_RESTAURANT', fulfillmentType: 'DELIVERY' };
      const res = await call(target);
      expect(res.status).toBe(400);
      expect(h.transitionOrder).not.toHaveBeenCalled();
    });

  it('refuses PAYMENT_PENDING → RECEIVED by staff', async () => {
    h.order = { status: 'PAYMENT_PENDING', fulfillmentType: 'DELIVERY' };
    expect((await call('RECEIVED')).status).toBe(400);
    expect(h.transitionOrder).not.toHaveBeenCalled();
  });

  it('DELIVERED for pickup / dine-in, and for a READY delivery order only while no rider has it', async () => {
    h.order = { status: 'OUT_FOR_DELIVERY', fulfillmentType: 'DELIVERY' };
    expect((await call('DELIVERED')).status).toBe(400);
    for (const status of ['PENDING', 'ACCEPTED', 'PICKED_UP']) {
      h.order = { status: 'READY', fulfillmentType: 'DELIVERY', assignment: { status } };
      expect((await call('DELIVERED')).status).toBe(400);
      expect((await call('CANCELLED_BY_RESTAURANT')).status).toBe(400);
    }
    expect(h.transitionOrder).not.toHaveBeenCalled();
    h.order = { status: 'READY', fulfillmentType: 'DELIVERY', assignment: { status: 'CANCELLED' } };
    expect((await call('DELIVERED')).status).toBe(200);
    expect(h.transitionOrder).toHaveBeenLastCalledWith('o1', 'DELIVERED', expect.objectContaining({ from: 'READY', noActiveRider: true }));
    h.order = { status: 'READY', fulfillmentType: 'PICKUP' };
    expect((await call('DELIVERED')).status).toBe(200);
  });

  it('kitchen can run the board and reject a new order, but not cancel an accepted one', async () => {
    h.role = 'KITCHEN';
    expect((await call('ACCEPTED')).status).toBe(200);
    expect((await call('CANCELLED_BY_RESTAURANT')).status).toBe(200);
    expect(h.transitionOrder).toHaveBeenLastCalledWith('o1', 'CANCELLED_BY_RESTAURANT', expect.objectContaining({ from: 'RECEIVED' }));
    h.order = { status: 'PREPARING', fulfillmentType: 'DELIVERY' };
    expect((await call('CANCELLED_BY_RESTAURANT')).status).toBe(403);
  });

  it('returns a DTO, never the raw row', async () => {
    const body = await (await call('ACCEPTED')).json();
    expect(body).toEqual({ id: 'o1', code: 'C1', status: 'ACCEPTED', refund: 'NONE' });
    expect(h.refund).not.toHaveBeenCalled();
  });
});

describe('minutes chosen on accept', () => {
  const accept = (prepMinutes: unknown) =>
    POST({ json: async () => ({ status: 'ACCEPTED', prepMinutes }) } as any, { params: Promise.resolve({ id: 'o1' }) });
  it('passes them on, and refuses anything out of range', async () => {
    expect((await accept(25)).status).toBe(200);
    expect(h.transitionOrder).toHaveBeenLastCalledWith('o1', 'ACCEPTED', expect.objectContaining({ prepMinutes: 25 }));
    h.transitionOrder.mockClear();
    for (const bad of [0, -5, 121, 12.5, '20', null]) expect((await accept(bad)).status).toBe(400);
    expect(h.transitionOrder).not.toHaveBeenCalled();
  });
});

describe('restaurant cancellation', () => {
  it('refunds a paid order and reports the new status', async () => {
    h.refund.mockResolvedValue('STARTED');
    const res = await call('CANCELLED_BY_RESTAURANT', 'Rejected by admin');
    expect(res.status).toBe(200);
    expect(h.refund).toHaveBeenCalledWith('o1', 'u1');
    expect(h.orderUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ cancelReason: 'Rejected by admin', cancelledBy: 'u1' }) }));
    expect(await res.json()).toMatchObject({ status: 'REFUND_PENDING', refund: 'STARTED' });
  });

  it('reports no refund for unpaid orders, and never refunds on a repeated click', async () => {
    const res = await call('CANCELLED_BY_RESTAURANT');
    expect(h.transitionOrder).toHaveBeenCalledTimes(1);
    expect(await res.json()).toMatchObject({ status: 'CANCELLED_BY_RESTAURANT', refund: 'NONE' });
    h.refund.mockClear();
    h.order = { status: 'CANCELLED_BY_RESTAURANT', fulfillmentType: 'DELIVERY' };
    await call('CANCELLED_BY_RESTAURANT');
    expect(h.refund).not.toHaveBeenCalled();
  });
});
