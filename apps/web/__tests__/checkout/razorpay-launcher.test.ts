import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { launchPayment } from '@/lib/launch-payment';
import { needsRedirectCheckout } from '@/lib/razorpay-checkout';

// The rule under test: once Razorpay may have taken money, nothing the customer sees says "failed".
type Options = Record<string, any>;
const CHROME = 'Mozilla/5.0 (Linux; Android 13; Redmi Note 12) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';
const INSTAGRAM = `${CHROME} Instagram 330.0.0.0 Android`;
const STATUS = '/checkout/payment-status?orderId=o1';
const session = {
  providerName: 'razorpay',
  providerOrderId: 'order_1',
  publicKey: 'rzp_test_x',
  amount: 420.5,
  currency: 'INR',
  prefill: { name: 'Priya', contact: '+919000000001' },
  callbackUrl: 'https://flavrly.in/api/payments/rzp/callback',
};

let opened: Options;
let fail: (r: unknown) => void;
const fetchMock = vi.fn();

function install(onOpen: () => void, userAgent = CHROME) {
  class Razorpay {
    constructor(o: Options) { opened = o; }
    on(_e: string, cb: (r: unknown) => void) { fail = cb; }
    open() { onOpen(); }
  }
  vi.stubGlobal('window', { Razorpay });
  vi.stubGlobal('navigator', { userAgent });
}
const succeed = () => opened.handler({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
const launch = () => launchPayment('o1', session, { merchantName: 'Spice Route' });
const answer = (status: number, body: unknown) => fetchMock.mockResolvedValue(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Razorpay checkout options', () => {
  it('puts UPI first, hides UPI Collect, prefills and uses the brand colour', async () => {
    install(() => opened.modal.ondismiss());
    await launch();
    expect(opened).toMatchObject({ key: 'rzp_test_x', order_id: 'order_1', amount: 42050, currency: 'INR', name: 'Spice Route', prefill: session.prefill, theme: { color: '#f23e5c' } });
    expect(opened.config.display.sequence).toEqual(['block.upi']);
    expect(opened.config.display.hide).toContainEqual({ method: 'upi', flows: ['collect'] });
    expect(JSON.stringify(opened.config.display.blocks)).not.toContain('collect');
    expect(opened.redirect).toBeUndefined();
  });
  it('redirects through the callback route in browsers without popup support', async () => {
    install(() => opened.modal.ondismiss(), INSTAGRAM);
    await launch();
    expect(opened).toMatchObject({ callback_url: session.callbackUrl, redirect: true });
    expect(opened.handler).toBeUndefined();
  });
  it('recognises in-app browsers but not ordinary Chrome', () => {
    expect(needsRedirectCheckout(CHROME)).toBe(false);
    for (const ua of [INSTAGRAM, `${CHROME} [FBAN/FB4A]`, `${CHROME} UCBrowser/13`, `${CHROME} OPR/80`, 'Mozilla/5.0 (Linux; Android 13; wv) Chrome/126']) {
      expect(needsRedirectCheckout(ua)).toBe(true);
    }
  });
});

describe('Razorpay outcomes', () => {
  it('phone order: the link checks the payment and stays on its own page, paid or not', async () => {
    const byLink = () => launchPayment('', session, { merchantName: 'Spice Route', payToken: 'tok' });
    install(succeed);
    answer(200, { ok: true });
    expect(await byLink()).toMatchObject({ href: '/pay?t=tok' });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/pay/verify');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ t: 'tok', providerOrderId: 'order_1', providerPaymentId: 'pay_1', signature: 'sig' });
    answer(409, { ok: false, reason: 'refunding' });
    expect(await byLink()).toMatchObject({ href: '/pay?t=tok' });
  });
  it('verified: order page with a success message', async () => {
    install(succeed);
    answer(200, { ok: true });
    expect(await launch()).toMatchObject({ href: '/orders/o1', notice: { tone: 'success' } });
  });
  it.each([
    ['still pending', 202, { ok: false, pending: true }],
    ['not ok', 200, { ok: false }],
    ['signature refused', 400, 'Failed'],
    ['payment not found', 404, 'Payment not found'],
    ['rate limited', 429, 'Too many'],
    ['server error', 500, '<html>'],
    ['unreadable reply', 200, '<html>'],
  ])('%s after Razorpay success: confirming, never failed', async (_n, status, body) => {
    install(succeed);
    answer(status, body);
    expect(await launch()).toEqual({ kind: 'route', href: STATUS });
  });
  it('network error after success: confirming', async () => {
    install(succeed);
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(await launch()).toEqual({ kind: 'route', href: STATUS });
  });
  it('a verify call that never answers does not trap the customer', async () => {
    vi.useFakeTimers();
    install(succeed);
    fetchMock.mockReturnValue(new Promise(() => {}));
    const result = launch();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(await result).toEqual({ kind: 'route', href: STATUS });
  });
  it('a dismiss event after success is ignored', async () => {
    install(() => { succeed(); opened.modal.ondismiss(); });
    answer(200, { ok: true });
    expect(await launch()).toMatchObject({ href: '/orders/o1' });
  });
  it('closed window: the status page asks the server, with no failure claim', async () => {
    install(() => opened.modal.ondismiss());
    expect(await launch()).toEqual({ kind: 'route', href: STATUS, notice: undefined });
  });
  it('declined attempt, then closed: gives the reason and still asks the server', async () => {
    install(() => { fail({ error: { description: 'Insufficient funds.' } }); opened.modal.ondismiss(); });
    expect(await launch()).toMatchObject({ href: STATUS, notice: { tone: 'info', text: expect.stringContaining('Insufficient funds.') } });
  });
  it('declined attempt, then a retry that works: paid', async () => {
    install(() => { fail({ error: {} }); succeed(); });
    answer(200, { ok: true });
    expect(await launch()).toMatchObject({ href: '/orders/o1', notice: { tone: 'success' } });
  });
  it('script blocked: the order page explains it, and a later try loads again', async () => {
    const scripts: any[] = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', { createElement: () => ({ remove() {} }), body: { appendChild: (el: any) => { scripts.push(el); queueMicrotask(() => el.onerror()); } } });
    expect(await launch()).toMatchObject({ href: '/orders/o1', notice: { tone: 'error', text: expect.stringContaining('didn’t load') } });
    await launch();
    expect(scripts).toHaveLength(2);
  });
});
