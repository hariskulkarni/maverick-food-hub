import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { moneyNeverArrived, orderPaymentState, refundBankRef } from '@/lib/checkout-helpers';
import { PaymentCard, type RefundView } from '@/app/(customer)/orders/[id]/payment-card';
import { OrderTrackerClient } from '@/app/(customer)/orders/[id]/tracker-client';

vi.mock('@/app/(customer)/orders/reorder-button', () => ({ ReorderButton: () => null })); // needs the cart
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const pay = (status: string, method = 'RAZORPAY') => ({ status, method });

describe('orderPaymentState', () => {
  it('one captured payment means paid, whatever the other attempts say', () => {
    expect(orderPaymentState({ status: 'RECEIVED', paymentMethod: 'RAZORPAY', payments: [pay('FAILED'), pay('CAPTURED'), pay('REFUNDED')] })).toBe('PAID');
  });
  it('pending and unpaid', () => {
    expect(orderPaymentState({ status: 'PAYMENT_PENDING', paymentMethod: 'RAZORPAY', payments: [pay('PENDING')] })).toBe('UNCONFIRMED');
    expect(orderPaymentState({ status: 'PAYMENT_FAILED', paymentMethod: 'RAZORPAY', payments: [pay('AUTHORIZED')] })).toBe('CONFIRMING');
    expect(orderPaymentState({ status: 'PAYMENT_FAILED', paymentMethod: 'RAZORPAY', payments: [pay('FAILED')] })).toBe('UNPAID');
  });
  it('cash, cash paid online at the door, wallet, refunded', () => {
    expect(orderPaymentState({ status: 'ACCEPTED', paymentMethod: 'COD', payments: [pay('PENDING', 'COD')] })).toBe('CASH');
    expect(orderPaymentState({ status: 'DELIVERED', paymentMethod: 'COD', payments: [pay('PENDING', 'COD'), pay('CAPTURED')] })).toBe('PAID');
    const back = { paymentMethod: 'COD', payments: [pay('PENDING', 'COD'), pay('REFUNDED', 'RAZORPAY')] };
    expect(orderPaymentState({ status: 'DELIVERED', ...back })).toBe('CASH'); // paid twice, the online payment went back
    expect(orderPaymentState({ status: 'REFUNDED', ...back })).toBe('REFUNDED');
    expect(orderPaymentState({ status: 'REFUNDED', paymentMethod: 'RAZORPAY', payments: [pay('CAPTURED')] })).toBe('REFUNDED'); // partly to the wallet
    expect(orderPaymentState({ status: 'ACCEPTED', paymentMethod: 'WALLET', payments: [] })).toBe('WALLET');
    expect(orderPaymentState({ status: 'REFUNDED', paymentMethod: 'PHONEPE', payments: [pay('REFUNDED', 'PHONEPE')] })).toBe('REFUNDED');
  });
});

describe('moneyNeverArrived', () => {
  it('unpaid online orders, also after they were closed as cancelled', () => {
    for (const [status, payments] of [['PAYMENT_PENDING', []], ['PAYMENT_FAILED', [pay('PENDING')]], ['CANCELLED_BY_ADMIN', [pay('FAILED')]], ['CANCELLED_BY_CUSTOMER', []]] as const) {
      expect(moneyNeverArrived({ status, paymentMethod: 'RAZORPAY', payments: [...payments] })).toBe(true);
    }
  });
  it('never a paid, refunded, cash or wallet order', () => {
    for (const [status, paymentMethod, payments] of [
      ['CANCELLED_BY_RESTAURANT', 'RAZORPAY', [pay('FAILED'), pay('CAPTURED')]], ['CANCELLED_BY_ADMIN', 'PHONEPE', [pay('REFUNDED', 'PHONEPE')]],
      ['CANCELLED_BY_CUSTOMER', 'COD', [pay('PENDING', 'COD')]], ['CANCELLED', 'WALLET', []], ['REFUNDED', 'RAZORPAY', [pay('REFUNDED')]], ['DELIVERED', 'RAZORPAY', [pay('CAPTURED')]],
    ] as const) {
      expect(moneyNeverArrived({ status, paymentMethod, payments: [...payments] })).toBe(false);
    }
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
    renderToStaticMarkup(createElement(PaymentCard, { order: { id: 'o1', status, paymentMethod: 'RAZORPAY', payments: [pay('CAPTURED')] }, refunds: r.map((x) => ({ ...refund, ...x })), noRefund: !r.length }));

  it('shows amount, destination, progress and bank reference', () => {
    expect(html([{}])).toMatch(/Refund on its way.*₹\s?200.*method you paid with/);
    expect(html([{ status: 'COMPLETED', bankRef: '10002233' }])).toMatch(/Refund sent.*10002233/);
    expect(html([{ status: 'COMPLETED', destination: 'WALLET' }])).toContain('wallet');
    expect(html([{ status: 'FAILED' }])).toContain('contact support');
  });
  it('a cancelled paid order without a refund says that, and where to ask', () => {
    for (const status of ['CANCELLED_BY_RESTAURANT', 'REFUND_PENDING']) {
      expect(html([], status)).toMatch(/We have your payment, and no refund has been sent yet.*href="\/help\?order=o1"/);
    }
    expect(html([], 'RECEIVED')).not.toContain('refund');
    expect(html([{}], 'CANCELLED_BY_RESTAURANT')).not.toContain('no refund has been sent yet');
  });
  it('shows refunds to the paisa', () => {
    expect(html([{ amount: 50.5 }])).toMatch(/₹\s?50\.50/);
  });
  it('the Paid online badge reaches 4.5:1 on its tint, light and dark', () => {
    expect(html([], 'RECEIVED')).toMatch(/bg-success\/10 text-foreground">Paid online/);
    const css = readFileSync('src/styles/globals.css', 'utf8');
    const rgb = (name: string, theme: number) => {
      const [h, s, l] = [...css.matchAll(new RegExp(`--${name}: ([\\d.]+) ([\\d.]+)% ([\\d.]+)%`, 'g'))][theme]!.slice(1).map(Number) as [number, number, number];
      const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
      return [0, 8, 4].map((n) => l / 100 - a * Math.max(-1, Math.min((n + h / 30) % 12 - 3, 9 - ((n + h / 30) % 12), 1)));
    };
    const luminance = (c: number[]) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    for (const theme of [0, 1]) {
      const tint = rgb('card', theme).map((v, i) => v * 0.9 + rgb('success', theme)[i]! * 0.1);
      const [hi, lo] = [luminance(tint), luminance(rgb('foreground', theme))].sort((a, b) => b - a) as [number, number];
      expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('order page', () => {
  const page = (o: object, noRefund = false) =>
    renderToStaticMarkup(createElement(OrderTrackerClient, {
      noRefund,
      order: {
        id: 'o1', code: 'ORD-1', status: 'PAYMENT_PENDING', paymentMethod: 'RAZORPAY', fulfillmentType: 'PICKUP', placedAt: '2026-12-27T10:00:00.000Z',
        items: [{ id: 'i1', name: 'Tikka', quantity: 1, unitPrice: '150' }], subtotal: '150', discountAmount: '0', walletApplied: '0', loyaltyApplied: '0',
        taxAmount: '4.5', packagingFee: '0', deliveryFee: '0', total: '154.5', payments: [pay('PENDING')], statusEvents: [], ...o,
      },
    }));

  it('an open attempt: one message, with Pay now and a way to check, and no claim that money is arriving', () => {
    const html = page({});
    expect(html.match(/No payment confirmed yet/g)).toHaveLength(2); // banner and payment card
    expect(html).not.toContain('Waiting for confirmation');
    expect(html).toContain('Check your payment');
    expect(html).toMatch(/Pay now · ₹\s?154\.50/);
    expect(html).toMatch(/Tax.*₹\s?4\.50.*Total.*₹\s?154\.50/);
  });
  it('shows the pickup code only once the order is paid', () => {
    const code = { pickupCode: '4826' };
    for (const status of ['PAYMENT_PENDING', 'PAYMENT_FAILED', 'CANCELLED_BY_ADMIN']) expect(page({ ...code, status })).not.toContain('Your pickup code');
    expect(page({ ...code, status: 'RECEIVED', payments: [pay('CAPTURED')] })).toContain('Your pickup code');
  });
  it('money already held by the bank: waiting, and no second payment offered', () => {
    const html = page({ payments: [pay('AUTHORIZED')] });
    expect(html).toContain('Waiting for confirmation');
    expect(html).not.toContain('Pay now');
  });
  it('a cancelled paid order waiting for our review is not called a pending refund', () => {
    const order = { status: 'REFUND_PENDING', payments: [pay('CAPTURED')], statusEvents: ['CANCELLED_BY_RESTAURANT', 'REFUND_PENDING'].map((status) => ({ status, createdAt: '2026-12-27T10:00:00.000Z' })) };
    const html = page(order, true);
    expect(html).toContain('Cancelled by Restaurant');
    expect(html).toContain('no refund has been sent yet');
    expect(html).not.toContain('Refund Under Review');
    expect(page(order)).toContain('Refund Under Review');
  });
  it('a pickup order says where to collect it until it is handed over; every order names the restaurant', () => {
    const branch = { name: 'Lake Road', line1: '1 Lake Road', city: 'Testville', postalCode: '500001', phone: '100', latitude: null, longitude: null, restaurant: { name: 'Test Kitchen' } };
    const html = page({ branch, status: 'READY', payments: [pay('CAPTURED')] });
    for (const text of ['Collect from', 'Test Kitchen', '1 Lake Road, Testville 500001', 'href="tel:100"', 'query=Test%20Kitchen%2C%201%20Lake%20Road']) expect(html).toContain(text);
    for (const o of [{ fulfillmentType: 'DELIVERY' }, { status: 'DELIVERED' }, { status: 'CANCELLED_BY_RESTAURANT' }]) {
      const other = page({ branch, payments: [pay('CAPTURED')], ...o });
      expect(other).not.toContain('Collect from');
      expect(other).toContain('Test Kitchen');
    }
  });
  it('shows the size and add-ons of a dish', () => {
    expect(page({ items: [{ id: 'i1', name: 'Lassi', quantity: 1, unitPrice: '150', selectedVariantName: 'Large', modifiersSummary: 'No sugar' }] })).toContain('Large · No sugar');
  });
  it('a cancelled order says what went back to the wallet and how many points', () => {
    const card = (returned?: { wallet: number; points: number }) => renderToStaticMarkup(createElement(PaymentCard, {
      order: { id: 'o1', status: 'CANCELLED_BY_RESTAURANT', paymentMethod: 'WALLET', payments: [] }, refunds: [], noRefund: false, returned,
    }));
    expect(card({ wallet: 417.5, points: 20 })).toMatch(/₹\s?417\.50 is back in your wallet.*Loyalty points returned: 20/);
    expect(card({ wallet: 0, points: 0 })).not.toMatch(/back in your wallet|points returned/);
  });
});
