/** Real-PostgreSQL proof of the platform pages: reports, restaurants, brands, audit log. */
import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const session = { user: { id: 'sa', role: 'SUPER_ADMIN', name: 'Super' } };
vi.mock('@/server/auth', () => ({ auth: async () => session }));
vi.mock('@/server/api-auth', async (real) => ({ ...(await real<object>()), requireSuperAdminApi: async () => session, requireCapabilityApi: async () => session }));

import { GET as cancellations } from '@/app/api/platform/reports/cancellations/route';
import { makeAccount, prisma, uid } from './fixtures';

it('the cancellations report keeps an order that was refunded afterwards, and leaves out a refund without a cancellation', async () => {
  const acc = await makeAccount();
  const at = new Date('2034-02-02T10:00:00Z');
  const make = (status: string, cancelledAt: Date | null) => prisma.order.create({
    data: {
      code: `CX-${uid()}`, branchId: acc.branch.id, customerId: acc.customer.id, status: status as never, paymentMethod: 'RAZORPAY',
      subtotal: 300, total: 300, placedAt: at, cancelledAt, refunds: { create: { amount: 300, status: 'COMPLETED', destination: 'WALLET' } },
    },
  });
  const refunded = await make('REFUNDED', at);
  const old = await make('CANCELLED_BY_ADMIN', null);
  const notCancelled = await make('REFUNDED', null);
  const csv = await (await cancellations(new NextRequest('http://x/r?from=2034-02-02T00:00:00Z&to=2034-02-02T18:00:00Z'))).text();
  expect(csv).toMatch(new RegExp(`${refunded.code}.*300\\.00`));
  expect(csv).toContain(old.code);
  expect(csv).not.toContain(notCancelled.code);
});
