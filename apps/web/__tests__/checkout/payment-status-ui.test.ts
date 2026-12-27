import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PaymentStatusCard, type PaymentStatusCardProps } from '@/app/(customer)/checkout/payment-status/payment-status-card';
import { phaseFrom, watchPayment, type Rail, type StatusUpdate } from '@/app/(customer)/checkout/payment-status/states';

const card = (p: Partial<PaymentStatusCardProps>) =>
  renderToStaticMarkup(createElement(PaymentStatusCard, {
    rail: 'razorpay', phase: 'CONFIRMING', orderId: 'o1', orderCode: 'ORD-AB12', amount: 420, closed: false, slow: false,
    message: null, canRetry: false, busy: false, onPay: () => {}, onCheckAgain: () => {}, ...p,
  }));

describe('payment status card', () => {
  it('announces changes in one live region and shows order and amount', () => {
    const html = card({});
    expect(html).toContain('role="status"');
    expect(html).toContain('Confirming your payment');
    expect(html).toContain('ORD-AB12');
    expect(html).not.toContain('<button');
  });
  it('a long wait offers reassurance, a way out and support, but no second payment', () => {
    for (const html of [card({ slow: true }), card({ phase: 'STILL_CONFIRMING' })]) {
      expect(html).toContain('please don’t pay again');
      expect(html).toContain('href="/orders/o1"');
      expect(html).toContain('href="/help?order=o1"');
      expect(html).not.toContain('Pay now');
    }
    expect(card({ phase: 'STILL_CONFIRMING' })).toContain('Check again');
  });
  it('unpaid offers Pay now without calling it a failure', () => {
    const html = card({ phase: 'UNPAID' });
    expect(html).toMatch(/Pay now · ₹\s?420/);
    expect(html).not.toMatch(/fail|didn’t go through/i);
    expect(card({ phase: 'UNPAID', busy: true })).toMatch(/<button[^>]*disabled/);
  });
  it('a closed order cannot be paid', () => {
    expect(card({ phase: 'UNPAID', closed: true })).not.toContain('Pay now');
  });
  it('refund on its way: nothing to do, no pay button', () => {
    const html = card({ phase: 'REFUNDING' });
    expect(html).toContain('Your refund is on its way');
    expect(html).not.toContain('<button');
  });
  it('closed, paid and not refunded: says so, promises nothing, and offers help', () => {
    const html = card({ phase: 'NOT_REFUNDED', closed: true });
    expect(html).toContain('No refund has been sent yet');
    expect(html).toContain('href="/help?order=o1"');
    expect(html).not.toMatch(/on its way|sending your money|Pay now/);
  });
  it('a finished refund does not read as still on its way', () => {
    const html = card({ phase: 'REFUND_SENT' });
    expect(html).toContain('A refund has been sent');
    expect(html).not.toMatch(/on its way|We’re sending/);
  });
  it('shows paise', () => {
    expect(card({ phase: 'UNPAID', amount: 154.5 })).toMatch(/Pay now · ₹\s?154\.50/);
  });
  it('Flavrly PG failure: retry only when the server says it is safe', () => {
    const p = { rail: 'youpi' as Rail, phase: 'FAILED' as const, message: 'Payment not confirmed.' };
    expect(card(p)).not.toContain('Try payment again');
    expect(card({ ...p, canRetry: true })).toContain('Try payment again');
    expect(card({ rail: 'phonepe', phase: 'FAILED' })).toContain('Try payment again');
  });
});

describe('phaseFrom', () => {
  it('knows the refund states and treats anything unknown as confirming', () => {
    for (const state of [undefined, null, 'FAILED', 'whatever']) expect(phaseFrom('razorpay', { state })).toBe('CONFIRMING');
    expect(phaseFrom('razorpay', { state: 'REFUNDING', refundSent: false })).toBe('REFUNDING');
    expect(phaseFrom('razorpay', { state: 'REFUNDING', refundSent: true })).toBe('REFUND_SENT');
    expect(phaseFrom('razorpay', { state: 'NOT_REFUNDED' })).toBe('NOT_REFUNDED');
    expect(phaseFrom('phonepe', { state: 'FAILED', indeterminate: true })).toBe('CONFIRMING');
    expect(phaseFrom('phonepe', { state: 'FAILED' })).toBe('FAILED');
    expect(phaseFrom('youpi', { state: 'COMPLETED' })).toBe('PAID');
  });
});

describe('watchPayment', () => {
  const fetchMock = vi.fn();
  let state: StatusUpdate;
  let left: number[];
  let paused: boolean;
  const start = (rail: Rail = 'razorpay') =>
    watchPayment({ orderId: 'o1', rail, isPaused: () => paused, onUpdate: (u) => { state = { ...state, ...u }; }, onLeave: (ms) => left.push(ms) });
  const reply = (body: unknown, status = 200) => fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    state = { phase: 'CONFIRMING' };
    left = [];
    paused = false;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('paid: stops and moves on to the order', async () => {
    reply({ state: 'PAID' });
    start();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/payments/rzp/status?orderId=o1');
    expect(state.phase).toBe('PAID');
    expect(left).toEqual([1400]);
  });
  it('says unpaid only after two answers agree, then still notices a late payment', async () => {
    reply({ state: 'UNPAID' });
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(state.phase).toBe('CONFIRMING');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(state.phase).toBe('UNPAID');
    reply({ state: 'PAID' });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(state.phase).toBe('PAID');
  });
  it('errors never look like a failed payment, and the wait ends with a way forward', async () => {
    reply({ error: 'down' }, 500);
    start();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(state).toMatchObject({ phase: 'CONFIRMING', slow: true });
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(state.phase).toBe('STILL_CONFIRMING');
    const calls = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    expect(left).toEqual([]);
  });
  it('PhonePe: polls its own route, shows its error, and falls back to the order page after the wait', async () => {
    reply({ state: 'PENDING' });
    start('phonepe');
    await vi.advanceTimersByTimeAsync(7 * 60_000);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/payments/phonepe/status?orderId=o1');
    expect(left).toEqual([0]);
    reply({ state: 'FAILED', error: 'Declined by bank' });
    start('phonepe');
    await vi.advanceTimersByTimeAsync(0);
    expect(state).toMatchObject({ phase: 'FAILED', message: 'Declined by bank' });
  });
  it('Flavrly PG: passes on the server message and whether a retry is safe', async () => {
    reply({ state: 'FAILED', message: 'Payment not confirmed.', canRetry: true });
    start('youpi');
    await vi.advanceTimersByTimeAsync(0);
    expect(state).toMatchObject({ phase: 'FAILED', message: 'Payment not confirmed.', canRetry: true });
  });
  it('does not poll while the payment window is open, or after it is stopped', async () => {
    reply({ state: 'CONFIRMING' });
    paused = true;
    const stop = start();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(fetchMock).not.toHaveBeenCalled();
    paused = false;
    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
