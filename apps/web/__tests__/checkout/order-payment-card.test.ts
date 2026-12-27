import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { orderPaymentState, refundBankRef } from '@/lib/checkout-helpers';
import { PaymentCard, type RefundView } from '@/app/(customer)/orders/[id]/payment-card';

const pay = (status: string, method = 'RAZORPAY') => ({ status, method });

describe('orderPaymentState', () => {
  it('one captured payment means paid, whatever the other attempts say', () => {
    expect(orderPaymentState({ status: 'RECEIVED', paymentMethod: 'RAZORPAY', payments: [pay('FAILED'), pay('CAPTURED'), pay('REFUNDED')] })).toBe('PAID');
  });
  it('pending and unpaid', () => {
    expect(orderPaymentState({ status: 'PAYMENT_PENDING', paymentMethod: 'RAZORPAY', payments: [pay('PENDING')] })).toBe('CONFIRMING');
    expect(orderPaymentState({ status: 'PAYMENT_FAILED', paymentMethod: 'RAZORPAY', payments: [pay('AUTHORIZED')] })).toBe('CONFIRMING');
    expect(orderPaymentState({ status: 'PAYMENT_FAILED', paymentMethod: 'RAZORPAY', payments: [pay('FAILED')] })).toBe('UNPAID');
  });
  it('cash, cash paid online at the door, wallet, refunded', () => {
    expect(orderPaymentState({ status: 'ACCEPTED', paymentMethod: 'COD', payments: [pay('PENDING', 'COD')] })).toBe('CASH');
    expect(orderPaymentState({ status: 'DELIVERED', paymentMethod: 'COD', payments: [pay('PENDING', 'COD'), pay('CAPTURED')] })).toBe('PAID');
    expect(orderPaymentState({ status: 'ACCEPTED', paymentMethod: 'WALLET', payments: [] })).toBe('WALLET');
    expect(orderPaymentState({ status: 'REFUNDED', paymentMethod: 'PHONEPE', payments: [pay('REFUNDED', 'PHONEPE')] })).toBe('REFUNDED');
  });
});

describe('refundBankRef', () => {
  it('returns the reference, or null when there is none', () => {
    expect(refundBankRef({ arn: 'A1' })).toBe('A1');
    expect(refundBankRef({ arn: null })).toBeNull();
    expect(refundBankRef(null)).toBeNull();
  });
});

describe('PaymentCard', () => {
  const refund: RefundView = { id: 'r1', amount: 200, destination: 'ORIGINAL_PAYMENT', status: 'PENDING', createdAt: '2026-12-27T10:00:00.000Z', bankRef: null };
  const html = (r: Partial<RefundView>[] , status = 'REFUND_INITIATED') =>
    renderToStaticMarkup(createElement(PaymentCard, { order: { id: 'o1', status, paymentMethod: 'RAZORPAY', payments: [pay('CAPTURED')] }, refunds: r.map((x) => ({ ...refund, ...x })) }));

  it('shows amount, destination, progress and bank reference', () => {
    expect(html([{}])).toMatch(/Refund on its way.*₹\s?200.*method you paid with/);
    expect(html([{ status: 'COMPLETED', bankRef: '10002233' }])).toMatch(/Refund sent.*10002233/);
    expect(html([{ status: 'COMPLETED', destination: 'WALLET' }])).toContain('wallet');
    expect(html([{ status: 'FAILED' }])).toContain('contact support');
  });
  it('a cancelled paid order says where a refund will appear, without promising one', () => {
    expect(html([], 'CANCELLED_BY_RESTAURANT')).toContain('Any refund for this order will show here');
  });
});
