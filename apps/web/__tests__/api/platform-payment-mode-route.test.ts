/** /api/platform/payment-mode: SUPER_ADMIN + 2FA only, audited with before and after, and no key in the answer. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  gate: {} as any, limited: false, audit: vi.fn(), set: vi.fn(), mode: vi.fn(async () => 'live'),
  prisma: { restaurant: { findMany: vi.fn() }, order: { groupBy: vi.fn() } },
}));
vi.mock('@/server/observability/access', () => ({ superAdmin2faSession: async () => h.gate }));
vi.mock('@/server/audit', () => ({ audit: h.audit }));
vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/db', () => ({ prisma: h.prisma }));
vi.mock('@/server/payments', () => ({ checkoutGateway: async (id: string, test: boolean) => (id === 'r1' && !test ? 'RAZORPAY' : id === 'r2' && test ? 'RAZORPAY' : null) }));
vi.mock('@/server/payments/mode', () => ({ paymentMode: h.mode, setPaymentMode: h.set }));
vi.mock('@/server/payments/razorpay-reconcile', () => ({ PAYABLE_STATUSES: ['PAYMENT_PENDING'] }));
vi.mock('@/server/staff-orders', () => ({ ACTIVE_BOARD_STATUSES: ['RECEIVED'] }));
vi.mock('@/server/http/rate-limit', () => ({
  rateLimit: async () => (h.limited ? { ok: false, response: new Response(null, { status: 429 }) } : { ok: true }), clientIp: () => '203.0.113.5',
}));

import { NextRequest } from 'next/server';
import { GET, PUT } from '@/app/api/platform/payment-mode/route';
import { csrfGuard } from '@/server/http/csrf';

const url = 'https://portal.flavrly.in/api/platform/payment-mode';
const put = (body: unknown, headers = {}) => new NextRequest(url, { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  h.limited = false;
  h.gate = { ok: { userId: 'sa1' } };
  h.set.mockResolvedValue({ before: 'live', changedAt: new Date() });
  h.prisma.restaurant.findMany.mockResolvedValue([{ id: 'r1', name: 'One', branches: [{ id: 'b1' }, { id: 'b2' }] }, { id: 'r2', name: 'Two', branches: [] }]);
  h.prisma.order.groupBy.mockResolvedValue([
    { branchId: 'b1', isTest: false, _count: { _all: 2 } }, { branchId: 'b2', isTest: false, _count: { _all: 1 } }, { branchId: 'b2', isTest: true, _count: { _all: 4 } },
  ]);
});

describe('who may', () => {
  it.each([['unauthenticated', 401], ['role', 403], ['2fa', 403]])('%s: %i for both, and nothing changes', async (deny, status) => {
    h.gate = { deny };
    expect((await GET()).status).toBe(status);
    expect((await PUT(put({ mode: 'test' }))).status).toBe(status);
    expect(h.set).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });
  it('refuses another site, too many tries and an unknown mode', async () => {
    expect(csrfGuard(put({ mode: 'test' }, { origin: 'https://evil.example', host: 'portal.flavrly.in' }), '/api/platform/payment-mode')?.status).toBe(403);
    h.limited = true;
    expect((await PUT(put({ mode: 'test' }))).status).toBe(429);
    h.limited = false;
    for (const body of [{}, { mode: 'TEST' }, null]) expect((await PUT(put(body))).status).toBe(400);
    expect(h.set).not.toHaveBeenCalled();
  });
});

it('switches, and writes down before and after', async () => {
  expect(await (await PUT(put({ mode: 'test' }))).json()).toEqual({ mode: 'test' });
  expect(h.set).toHaveBeenCalledWith('test', 'sa1');
  expect(h.audit).toHaveBeenCalledWith('platform.payment_mode.update', expect.objectContaining({ actorId: 'sa1', before: { mode: 'live' }, after: { mode: 'test' } }));
});

it('lists readiness and open orders, and nothing else', async () => {
  expect(await (await GET()).json()).toEqual({
    mode: 'live',
    restaurants: [
      { id: 'r1', name: 'One', liveReady: true, testReady: false, openLive: 3, openTest: 4 },
      { id: 'r2', name: 'Two', liveReady: false, testReady: true, openLive: 0, openTest: 0 },
    ],
  });
});
