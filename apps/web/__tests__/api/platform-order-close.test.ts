import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ gate: null as any, status: 'OUT_FOR_DELIVERY', transition: vi.fn(), refund: vi.fn(), audit: vi.fn() }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => h.gate }));
vi.mock('@/server/audit', () => ({ audit: h.audit }));
vi.mock('@/server/db', () => ({ prisma: { order: { findUnique: async () => ({ status: h.status }) } } }));
vi.mock('@/server/escalations', () => ({ resolveOrderEscalations: vi.fn() }));
vi.mock('@/server/cancel-refund', () => ({ refundAfterRestaurantCancel: h.refund }));
vi.mock('@/server/orders', () => {
  class OrderTransitionError extends Error {}
  return { transitionOrder: h.transition, OrderTransitionError };
});

import { OrderTransitionError } from '@/server/orders';
import { POST } from '@/app/api/platform/orders/[id]/close/route';

const call = (body: unknown) =>
  POST(new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id: 'o1' }) });

beforeEach(() => {
  vi.clearAllMocks();
  h.gate = { user: { id: 'admin1', role: 'SUPER_ADMIN' } };
  h.status = 'OUT_FOR_DELIVERY';
  h.refund.mockResolvedValue('STARTED');
});

describe('support closes an order', () => {
  it('cancels an undelivered order, refunds it and records who did it', async () => {
    const res = await call({ action: 'CANCEL', reason: 'Rider unreachable' });
    expect(await res.json()).toEqual({ ok: true, refund: 'STARTED' });
    expect(h.transition).toHaveBeenCalledWith('o1', 'CANCELLED_BY_ADMIN', { from: 'OUT_FOR_DELIVERY', actorId: 'admin1', note: 'Rider unreachable' });
    expect(h.audit).toHaveBeenCalledWith('order.cancel', expect.objectContaining({ actorId: 'admin1', entityId: 'o1' }));
  });
  it('marks delivered without a refund', async () => {
    await call({ action: 'DELIVERED', reason: 'Code would not work' });
    expect(h.transition).toHaveBeenCalledWith('o1', 'DELIVERED', expect.anything());
    expect(h.refund).not.toHaveBeenCalled();
  });
  it('needs a reason and a super admin, and never refunds when the order moved', async () => {
    expect((await call({ action: 'CANCEL', reason: '' })).status).toBe(400);
    h.transition.mockRejectedValueOnce(new OrderTransitionError('moved'));
    expect((await call({ action: 'CANCEL', reason: 'Too late' })).status).toBe(409);
    h.gate = new Response('Forbidden', { status: 403 });
    expect((await call({ action: 'CANCEL', reason: 'Too late' })).status).toBe(403);
    expect(h.refund).not.toHaveBeenCalled();
  });
});
