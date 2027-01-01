import { expect, it, vi } from 'vitest';

vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => ({ user: { id: 'boss', role: 'SUPER_ADMIN' } }) }));

import { GET } from '@/app/api/platform/reports/delayed-orders/route';
import { makeAccount, prisma, uid } from './fixtures';

it('an order for later is measured from the time the customer chose', async () => {
  const { branch, customer } = await makeAccount();
  const now = Date.now();
  const at = (minAgo: number) => new Date(now - minAgo * 60_000);
  const make = (code: string, scheduledFor: Date | null) => prisma.order.create({
    data: { code, branchId: branch.id, customerId: customer.id, status: 'DELIVERED', subtotal: 100, total: 100, paymentMethod: 'COD', placedAt: at(300), scheduledFor, deliveredAt: at(10) } as any,
  });
  const [slow, later, laterSlow] = [`SLOW-${uid()}`, `LATER-${uid()}`, `LATE2-${uid()}`];
  await make(slow, null);
  await make(later, at(30));
  await make(laterSlow, at(90));
  const body = await (await GET(new Request('http://x/?format=csv') as never)).text();
  expect(body).toContain(slow);
  expect(body).toContain(laterSlow);
  expect(body).not.toContain(later);
});
