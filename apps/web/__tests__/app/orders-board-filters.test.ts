import { describe, expect, it } from 'vitest';
import { FILTERS } from '@/app/admin/orders/orders-board';

const shown = (key: string, order: object) => (FILTERS.find((f) => f.key === key) as { match: (o: object) => boolean }).match(order);
const order = (status: string, payment: string | null, paymentMethod = 'RAZORPAY') => ({ status, paymentMethod, payments: payment ? [{ status: payment, method: 'RAZORPAY' }] : [] });

describe('restaurant orders board: Online paid', () => {
  it('lists an order only when the money was received', () => {
    expect(shown('ONLINE', order('DELIVERED', 'CAPTURED'))).toBe(true);
    expect(shown('ONLINE', order('DELIVERED', 'CAPTURED', 'COD'))).toBe(true); // cash order paid online at the door
    for (const o of [order('PAYMENT_FAILED', 'PENDING'), order('PAYMENT_FAILED', 'FAILED'), order('PAYMENT_PENDING', null), order('CANCELLED_BY_ADMIN', 'FAILED'), order('DELIVERED', null, 'COD')]) {
      expect(shown('ONLINE', o)).toBe(false);
    }
  });
  it('lists unpaid orders on their own', () => {
    expect(shown('UNPAID', order('PAYMENT_FAILED', 'PENDING'))).toBe(true);
    expect(shown('UNPAID', order('CANCELLED_BY_ADMIN', 'FAILED'))).toBe(true); // closed after a day without the money
    for (const o of [order('DELIVERED', 'CAPTURED'), order('CANCELLED_BY_ADMIN', 'CAPTURED'), order('CANCELLED_BY_ADMIN', null, 'COD')]) expect(shown('UNPAID', o)).toBe(false);
  });
});
