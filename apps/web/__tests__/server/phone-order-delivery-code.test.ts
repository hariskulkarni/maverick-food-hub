/** The delivery code on a phone order: only on the receipt of a paid link, in the same cases as the pickup code. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ row: null as any }));
vi.stubEnv('NEXTAUTH_SECRET', 'test');
vi.mock('@/server/db', () => ({
  prisma: {
    phoneOrder: { findUnique: async () => h.row, findMany: async () => [h.row] },
    branch: { findUniqueOrThrow: async () => ({ phone: null, restaurant: { name: 'Test Kitchen', logoUrl: null, contactPhone: null } }) },
    user: { findUnique: async () => ({ name: 'Staff', role: 'ADMIN' }) },
  },
}));
vi.mock('@/server/phone-order-rules', async (orig) => ({
  ...(await orig<typeof import('@/server/phone-order-rules')>()), orderUnavailable: async () => null, phonePaymentsAvailable: async () => true,
}));
vi.mock('@/server/payments/razorpay-link', async (orig) => ({ ...(await orig<typeof import('@/server/payments/razorpay-link')>()), linkTextAccount: async () => null }));

import { Receipt } from '@/components/phone-orders/pay-client';
import { payView } from '@/server/phone-order-pay';
import { listPhoneOrders } from '@/server/phone-orders';

const CODE = '7391';
const link = 'a'.repeat(32);
const set = (order: object = {}, row: object = {}) => {
  h.row = {
    id: 'p1', orderId: 'o1', branchId: 'b1', restaurantId: 'r1', callerName: 'Asha Rao', closedReason: null, openedAt: null, lastSentAt: null, sendCount: 1, createdById: 's1',
    createdAt: new Date(), expiresAt: new Date(Date.now() + 600_000),
    order: {
      id: 'o1', code: 'FL-1', status: 'OUT_FOR_DELIVERY', branchId: 'b1', fulfillmentType: 'DELIVERY', deliveryOtp: CODE, deliveryOtpVerified: false, pickupCode: null, pickupCodeVerified: false,
      cancelledAt: null, cancelReason: null, scheduledFor: null, estimatedReadyAt: null, estimatedDeliveryAt: null, items: [], payments: [], refunds: [], address: { city: 'Pune' },
      subtotal: 300, discountAmount: 0, deliveryFee: 0, packagingFee: 0, taxAmount: 0, total: 300,
      customer: { id: 'c1', phone: null }, statusEvents: [{ createdAt: new Date() }], branch: { restaurant: { name: 'Test Kitchen' } },
      ...order,
    },
    ...row,
  };
};
beforeEach(() => set());

describe('delivery code on the payment link', () => {
  it('is on the receipt of a paid delivery order', async () => {
    const view = await payView(link);
    expect(view).toMatchObject({ state: 'PAID', deliveryCode: CODE, pickupCode: null });
    expect(renderToStaticMarkup(createElement(Receipt, { view }))).toContain(CODE);
  });

  it.each([
    ['not paid yet', { status: 'PAYMENT_PENDING', statusEvents: [] }, {}, 'OPEN'],
    ['payment failed', { status: 'PAYMENT_FAILED', statusEvents: [] }, {}, 'OPEN'],
    ['money still with the bank', { status: 'PAYMENT_PENDING', statusEvents: [], payments: [{ status: 'AUTHORIZED', updatedAt: new Date() }] }, {}, 'PAYING'],
    ['paid, then cancelled', { status: 'CANCELLED_BY_RESTAURANT', cancelledAt: new Date() }, {}, 'PAID'],
    ['already handed over', { status: 'DELIVERED', deliveryOtpVerified: true }, {}, 'PAID'],
    ['"not my order"', { status: 'CANCELLED_BY_CUSTOMER', statusEvents: [], cancelledAt: new Date() }, { closedReason: 'NOT_MINE' }, 'NOT_MINE'],
    ['"not my order", even if the order was paid', {}, { closedReason: 'NOT_MINE' }, 'NOT_MINE'],
  ])('is not sent: %s', async (_name, order, row, state) => {
    set(order, row);
    const view = await payView(link);
    expect(view.state).toBe(state);
    expect(JSON.stringify(view)).not.toContain(CODE);
  });

  it('a pickup order shows its pickup code only', async () => {
    set({ fulfillmentType: 'PICKUP', pickupCode: '4826' });
    expect(await payView(link)).toMatchObject({ pickupCode: '4826', deliveryCode: null });
  });

  it('staff get neither the code nor, once paid, the link to it', async () => {
    const staff = { restaurantId: 'r1', userId: 's1' } as any;
    const [paid] = await listPhoneOrders(staff);
    expect(paid!.stage).toBe('PAID');
    expect(JSON.stringify(paid)).not.toContain(CODE);
    expect(JSON.stringify(paid)).not.toMatch(/pay(\?|%3F)t/);
    set({ status: 'PAYMENT_PENDING', statusEvents: [] });
    const [open] = await listPhoneOrders(staff);
    expect(JSON.stringify(open)).not.toContain(CODE);
    expect(open!.link).toContain('/pay?t=');
  });
});
