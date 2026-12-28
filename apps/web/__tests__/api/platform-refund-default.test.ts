import { describe, it, expect, vi } from 'vitest';

const refundOrder = vi.hoisted(() => vi.fn(async (_input: unknown) => ({ refundId: 'f1', status: 'PENDING' })));
const session = { user: { id: 'admin1', role: 'SUPER_ADMIN' } };
vi.mock('@/server/db', () => ({ prisma: {} }));
vi.mock('@/server/auth', () => ({ auth: async () => session }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => session }));
vi.mock('@/server/refunds', () => ({ refundOrder, RefundError: class extends Error {} }));

import { POST } from '@/app/api/platform/orders/[id]/route';

const call = (body: object) =>
  POST(new Request('http://x/', { method: 'POST', body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id: 'o1' }) });

describe('platform refund destination', () => {
  it('goes to the original payment method unless the wallet is named', async () => {
    await call({ amount: 100 });
    expect(refundOrder).toHaveBeenLastCalledWith(expect.objectContaining({ destination: 'ORIGINAL_PAYMENT' }));
    await call({ amount: 100, destination: 'WALLET' });
    expect(refundOrder).toHaveBeenLastCalledWith(expect.objectContaining({ destination: 'WALLET' }));
  });
});
