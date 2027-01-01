/** What the customer's order page shows: pickup steps for a pickup order, and no hand-over code before payment. */
import { describe, expect, it } from 'vitest';
import { customerStatusLabel, orderSteps, stepStatus } from '@/lib/utils';
import { withoutUnpaidCodes } from '@/server/customer-order-view';

describe('order steps', () => {
  it('a pickup order has no rider step and ends collected', () => {
    expect(orderSteps('PICKUP')).toEqual(['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERED']);
    expect(customerStatusLabel('DELIVERED', 'PICKUP')).toBe('Collected');
  });
  it('a delivery order is unchanged', () => {
    expect(orderSteps('DELIVERY')).toContain('OUT_FOR_DELIVERY');
    expect(customerStatusLabel('DELIVERED', 'DELIVERY')).toBe('Delivered');
    expect([customerStatusLabel('READY', 'DELIVERY'), customerStatusLabel('READY', 'PICKUP')]).toEqual(['Food ready', 'Ready for Pickup']);
  });
  it('every rider status has a step, so the progress never falls back to the start', () => {
    for (const s of ['RIDER_ASSIGNED', 'RIDER_REACHED_RESTAURANT', 'PICKED_UP', 'RIDER_REACHED_CUSTOMER', 'DELIVERY_OTP_FAILED', 'CUSTOMER_UNREACHABLE']) expect(orderSteps('DELIVERY')).toContain(stepStatus(s));
    expect(stepStatus('RIDER_REACHED_CUSTOMER')).toBe('OUT_FOR_DELIVERY');
    expect(stepStatus('CANCELLED')).toBe('CANCELLED');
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
