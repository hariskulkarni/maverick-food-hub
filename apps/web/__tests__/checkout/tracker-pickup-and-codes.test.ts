/** What the customer's order page shows: pickup steps for a pickup order, and no hand-over code before payment. */
import { describe, expect, it } from 'vitest';
import { customerStatusLabel, orderSteps } from '@/lib/utils';
import { withoutUnpaidCodes } from '@/server/customer-order-view';

describe('order steps', () => {
  it('a pickup order has no rider step and ends collected', () => {
    expect(orderSteps('PICKUP')).toEqual(['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERED']);
    expect(customerStatusLabel('DELIVERED', 'PICKUP')).toBe('Collected');
  });
  it('a delivery order is unchanged', () => {
    expect(orderSteps('DELIVERY')).toContain('OUT_FOR_DELIVERY');
    expect(customerStatusLabel('DELIVERED', 'DELIVERY')).toBe('Delivered');
  });
});

describe('hand-over codes', () => {
  const codes = { deliveryOtp: '1234', pickupCode: 'AB12' };
  it.each(['PAYMENT_PENDING', 'PAYMENT_FAILED'])('%s: neither code leaves the server', (status) => {
    expect(withoutUnpaidCodes({ status, ...codes })).toEqual({ status, deliveryOtp: null, pickupCode: null });
  });
  it('a paid order keeps them', () => {
    expect(withoutUnpaidCodes({ status: 'RECEIVED', ...codes })).toMatchObject(codes);
  });
});
