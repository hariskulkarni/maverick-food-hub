import { describe, it, expect, vi } from 'vitest';

let order: any;
vi.mock('@/app/api/admin/orders/_helpers', () => ({
  requireOwnedOrder: async () => ({ session: {}, scopeRestaurantId: 'r1' }),
  orderScopeWhere: (id: string) => ({ id }),
}));
vi.mock('@/server/db', () => ({ prisma: { order: { findFirst: async () => order } } }));
const handleOrderRelease = vi.fn();
vi.mock('@/server/pg/fulfillment', () => ({ handleOrderRelease: (p: unknown) => handleOrderRelease(p) }));

import { NextRequest } from 'next/server';
import { GET as kot } from '@/app/api/admin/orders/[id]/kot/route';
import { outboxHandlers } from '@/server/pg/outbox-handlers';

const base = { id: 'o1', code: 'ORD-1', items: [], branch: { name: 'B', restaurant: { name: 'R' } }, placedAt: new Date(), customerNotes: null };

describe('KOT never prints an unpaid prepaid order', () => {
  it.each(['PAYMENT_PENDING', 'PAYMENT_FAILED'])('409 for %s', async (status) => {
    order = { ...base, status };
    const res = await kot(new NextRequest('http://x'), { params: Promise.resolve({ id: 'o1' }) });
    expect(res.status).toBe(409);
  });
  it('prints a received order', async () => {
    order = { ...base, status: 'RECEIVED' };
    const res = await kot(new NextRequest('http://x'), { params: Promise.resolve({ id: 'o1' }) });
    expect(res.status).toBe(200);
  });
});

describe('outbox registry', () => {
  it('routes ORDER_RELEASE to fulfillment', async () => {
    const p = { orderId: 'o1', attemptId: 'a1', paymentId: 'p1' };
    await outboxHandlers.ORDER_RELEASE(p, { id: 'x', topic: 'ORDER_RELEASE', aggregateId: 'o1', attempts: 1 });
    expect(handleOrderRelease).toHaveBeenCalledWith(p);
  });
});

describe('cron job routes are POST-only', () => {
  it('pg-worker and youpi-reconcile export no GET and compare secrets in constant time', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['src/app/api/platform/jobs/pg-worker/run/route.ts', 'src/app/api/platform/jobs/youpi-reconcile/run/route.ts']) {
      const src = readFileSync(f, 'utf8');
      expect(src).not.toMatch(/export\s+(const|async function)\s+GET/);
      expect(src).toContain('timingSafeEqual');
      expect(src).not.toContain('headerSecret === internalSecret');
    }
  });
});
