/** A crash between a cancellation and its refund: the minute job picks up support cancellations too (behaviour: tests/db/rzp-cancel-refund.test.ts). */
import { describe, it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({ refund: vi.fn(), queries: [] as string[] }));
vi.mock('@/server/db', () => ({
  prisma: {
    $queryRaw: async (sql: TemplateStringsArray) => {
      const q = sql.join('?');
      h.queries.push(q);
      return q.includes('"cancelledAt" BETWEEN') ? [{ id: 'o1' }] : [];
    },
  },
}));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/cancel-refund', () => ({ refundAfterRestaurantCancel: h.refund }));
vi.mock('@/server/payments/razorpay-inbox', () => ({ runEvents: vi.fn() }));
vi.mock('@/server/payments/razorpay-reconcile', () => ({ CLOSED_STATUSES: [], reconcileRazorpayPayment: vi.fn(), settleRazorpayPayment: vi.fn() }));
vi.mock('@/server/payments/razorpay-link', () => ({ closeUnneededLink: vi.fn() }));
vi.mock('@/server/razorpay/refunds', () => ({ sweepRazorpayRefunds: vi.fn() }));
vi.mock('@/server/jobs/lease', () => ({ acquireJobLease: async () => 'lease', releaseJobLease: vi.fn() }));

import { runRazorpaySweep } from '@/server/jobs/razorpay-sweep';

describe('razorpay sweep: cancelled but not refunded', () => {
  it('looks for restaurant and support cancellations, by status and by history', async () => {
    await runRazorpaySweep();
    const q = h.queries.find((x) => x.includes('"cancelledAt" BETWEEN'))!;
    expect(q).toMatch(/o\."status" IN \('CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN', 'REFUND_PENDING'\)/);
    expect(q).toMatch(/e\."status" IN \('CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN'\)/);
    expect(h.refund).toHaveBeenCalledWith('o1');
  });
});
