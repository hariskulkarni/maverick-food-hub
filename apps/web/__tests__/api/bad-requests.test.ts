/** Bodies and addresses nobody sends by hand: a clear refusal, never a server error. */
import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';

const session = { user: { id: 'u1', role: 'SUPER_ADMIN', name: 'A' } };
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { ...session.user, role: 'CUSTOMER', phone: '+910000000000', phoneVerified: true } }) }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => ({ user: { ...session.user, role: 'RIDER' } }) }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => session, requireCapabilityApi: async () => session }));
vi.mock('next-auth', () => ({ default: () => ({ auth: async () => null }) }));
vi.mock('@/server/auth.config', () => ({ authEdgeConfig: {} }));
const findPayment = vi.hoisted(() => vi.fn());
vi.mock('@/server/payments/reconcile', () => ({ findPhonePePayment: findPayment, reconcilePhonePePayment: vi.fn() }));
vi.mock('@/server/db', () => {
  const row = { id: 'x', userId: 'u1', riderId: 'x', status: 'ACTIVE', dineInEnabled: true, party: 'SUPER_ADMIN', user: {}, restaurant: { id: 'r', status: 'ACTIVE' } };
  const model = new Proxy({}, { get: () => async () => row });
  return { prisma: new Proxy({}, { get: () => model }) };
});

import { middleware } from '@/middleware';
import * as phonepe from '@/app/api/payments/phonepe/return/route';
import * as statement from '@/app/api/rider/reports/statement/route';

const params = Promise.resolve({ id: 'x', slug: 'x' });
const nothing = () => new NextRequest('https://localhost:3411/api/x', { method: 'POST', body: 'null' });

it.each([
  ['reservations', () => import('@/app/api/r/[slug]/reservations/route')],
  ['rider messages', () => import('@/app/api/rider/messages/route')],
  ['rider message reply', () => import('@/app/api/rider/messages/[id]/route')],
  ['rider payouts', () => import('@/app/api/rider/payouts/route')],
  ['rider referrals', () => import('@/app/api/rider/referrals/route')],
  ['rider support', () => import('@/app/api/rider/support/route')],
  ['rider support reply', () => import('@/app/api/rider/support/[id]/route')],
  ['platform messages', () => import('@/app/api/platform/messages/route')],
  ['platform message reply', () => import('@/app/api/platform/messages/[id]/route')],
  ['application refusal', () => import('@/app/api/platform/rider-applications/[id]/reject/route')],
  ['cash write-off', () => import('@/app/api/platform/cod/[id]/waive/route')],
])('%s: an empty JSON body is refused', async (_name, load) => {
  const { POST } = (await load()) as { POST: (req: NextRequest, ctx: { params: Promise<object> }) => Promise<Response> };
  expect((await POST(nothing(), { params })).status).toBe(400);
});

it('a zero byte or a bad date is refused', async () => {
  for (const at of ['/admin/orders/a%00b', '/api/orders?q=%00']) expect((await middleware(new NextRequest(`http://localhost:3000${at}`))).status).toBe(400);
  expect((await statement.GET(new NextRequest('http://x/api?from=abc'))).status).toBe(400);
});

it('PhonePe returns to the site the customer is on, whatever address this process sees', async () => {
  findPayment.mockResolvedValueOnce({ id: 'p', orderId: 'o1' });
  const res = await phonepe.POST(new NextRequest('https://localhost:3411/api/payments/phonepe/return?ref=m1', { method: 'POST' }));
  expect([res.status, res.headers.get('location')]).toEqual([303, '/checkout/payment-status?orderId=o1&ref=m1']);
  expect((await phonepe.GET(new NextRequest('https://localhost:3411/api/payments/phonepe/return'))).headers.get('location')).toBe('/orders');
});
