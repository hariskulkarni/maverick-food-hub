import { describe, it, expect } from 'vitest';
import { apiErrorMessage, canPayNow, checkoutAttempt, exactMoney, lostReplyMessage, moneyBack, sentAgain, shownPrice, submitMethod } from '@/lib/checkout-helpers';

describe('submitMethod (P0-1)', () => {
  it('₹0 order is settled by WALLET, otherwise the chosen method', () => {
    expect(submitMethod('PHONEPE', 0)).toBe('WALLET');
    expect(submitMethod('COD', 0)).toBe('WALLET');
    expect(submitMethod('RAZORPAY', 120)).toBe('RAZORPAY');
    expect(submitMethod('COD', undefined)).toBe('COD');
  });
});

describe('apiErrorMessage (P2-17)', () => {
  it('never returns raw JSON', () => {
    expect(apiErrorMessage('{"error":"Failed to place order","detail":"Restaurant is closed. Closed — opens at 11"}')).toBe('Restaurant is closed. Closed — opens at 11');
    expect(apiErrorMessage('{"error":"Your wallet does not cover this order."}')).toBe('Your wallet does not cover this order.');
    expect(apiErrorMessage('{"formErrors":[],"fieldErrors":{"items":["bad"]}}')).toBe('Some order details are invalid. Please review your cart.');
    expect(apiErrorMessage('Unauthorized')).toBe('Unauthorized');
    expect(apiErrorMessage('<html>oops</html>')).toMatch(/Something went wrong/);
    expect(apiErrorMessage('')).toMatch(/Something went wrong/);
  });
});

describe('checkoutAttempt', () => {
  it('keeps the id for the same request, and makes a new one for a changed cart or an old attempt', () => {
    const first = checkoutAttempt(null, 'cart-a', 0);
    expect(first.id).toMatch(/^[\w-]{8,64}$/);
    expect(checkoutAttempt(first, 'cart-a', 60_000).id).toBe(first.id);
    expect(checkoutAttempt(first, 'cart-b', 60_000).id).not.toBe(first.id);
    expect(checkoutAttempt(first, 'cart-a', 31 * 60_000).id).not.toBe(first.id);
  });
});

describe('canPayNow (P0-4)', () => {
  it('only unpaid online orders', () => {
    expect(canPayNow({ status: 'PAYMENT_PENDING', paymentMethod: 'PHONEPE' })).toBe(true);
    expect(canPayNow({ status: 'PAYMENT_FAILED', paymentMethod: 'RAZORPAY' })).toBe(true);
    expect(canPayNow({ status: 'RECEIVED', paymentMethod: 'PHONEPE' })).toBe(false);
    expect(canPayNow({ status: 'PAYMENT_PENDING', paymentMethod: 'COD' })).toBe(false);
  });
});

describe('lostReplyMessage', () => {
  it('says pressing again is safe only while the order carries an id', () => {
    expect(lostReplyMessage({ id: 'abcdefgh', request: 'r', at: 0 })).toMatch(/may already be saved.*safe to press/);
    const noId = lostReplyMessage({ id: undefined, request: 'r', at: 0 });
    expect(noId).toMatch(/may already be saved.*check your orders/);
    expect(noId).not.toContain('safe');
  });
});

describe('exactMoney', () => {
  it('shows paise, so the button equals what the gateway charges', () => {
    expect([exactMoney(154.5), exactMoney(50.5), exactMoney(564)].map((x) => x.replace(/\s/g, ''))).toEqual(['₹154.50', '₹50.50', '₹564.00']);
  });
});

describe('moneyBack', () => {
  const pay = (o: object = {}) => ({ id: 'p1', status: 'CAPTURED', extraCapturedAt: null, ...o });
  const refund = (status: string, paymentId: string | null = 'p1') => ({ status, paymentId });
  it('promises nothing when no refund exists or every one failed', () => {
    expect(moneyBack([pay()], [])).toBe('NOT_REFUNDED');
    expect(moneyBack([pay()], [refund('FAILED')])).toBe('NOT_REFUNDED');
    // The automatic refund is tried once, so a refused one is not on its way either.
    expect(moneyBack([pay({ extraCapturedAt: new Date() })], [refund('FAILED')])).toBe('NOT_REFUNDED');
  });
  it('on its way: a pending refund, or a late payment the job is about to refund', () => {
    expect(moneyBack([pay()], [refund('COMPLETED'), refund('PENDING')])).toBe('REFUNDING');
    expect(moneyBack([pay({ extraCapturedAt: new Date() })], [])).toBe('REFUNDING');
  });
  it('a finished refund is sent, not on its way', () => {
    expect(moneyBack([pay()], [refund('COMPLETED', null)])).toBe('REFUND_SENT');
    expect(moneyBack([pay({ status: 'REFUNDED', extraCapturedAt: new Date() })], [refund('COMPLETED')])).toBe('REFUND_SENT');
  });
});

describe('sentAgain', () => {
  const r = (status: string, min: number, amount = 100, paymentId: string | null = 'p1') => ({ status, amount, paymentId, createdAt: new Date(min * 60_000) });
  it('hides a failed refund only when a newer attempt on the same payment covers it', () => {
    const failed = r('FAILED', 1);
    expect(sentAgain(failed, [failed, r('COMPLETED', 2)])).toBe(true);
    for (const other of [r('COMPLETED', 0), r('COMPLETED', 2, 50), r('COMPLETED', 2, 100, 'p2')]) expect(sentAgain(failed, [failed, other])).toBe(false);
    expect(sentAgain(r('PENDING', 1), [r('COMPLETED', 2)])).toBe(false);
  });
});

describe('shownPrice', () => {
  const size = (price: number, isAvailable = true) => ({ price, isAvailable });
  it.each([
    ['no sizes: its own price', [], { price: 250, bySize: false, from: false }],
    ['the lowest size, from', [size(180), size(320)], { price: 180, bySize: true, from: true }],
    ['a sold-out size does not count', [size(180, false), size(320)], { price: 320, bySize: true, from: false }],
    ['all sold out: still the sizes', [size(180, false), size(320, false)], { price: 180, bySize: true, from: true }],
  ])('%s', (_, sizes, shown) => expect(shownPrice(250, sizes)).toEqual(shown));
});
