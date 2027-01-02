/** Razorpay setup states, money and deadline wording, console rows, and refund states. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AttentionSummary, RazorpayConsole, recheckMessage, table } from '@/components/razorpay/console';
import { disconnectWarning, RazorpaySetup, SetupView } from '@/components/razorpay/setup';
import { TestModeView, toPaise } from '@/components/razorpay/test-mode';
import { BLOCKER_STEP, deadline, firstOpenStep, getJson, inr, ownWebhookUrl, readiness, stepStates, whenIst } from '@/components/razorpay/shared';
import { RefundPanel } from '@/app/platform/orders/refund-panel';
import { collectedBy, destinations, resultText } from '@/lib/refund-options';
import { WhoHoldsMoney } from '@/app/platform/settlements/who-holds-money';
import { computeSettlementLine } from '@/server/settlement';
import type { RzpPaymentRow, RzpRefundRow, RzpSetupStatus, RzpTestStatus } from '@/lib/razorpay-types';

const none: RzpSetupStatus = {
  connection: 'DISCONNECTED', owner: null, inherited: false, activeGateway: null, site: 'live', mode: null, keyIdMasked: null,
  webhookUrl: null, webhookSecretSet: false, webhookEvents: [], lastWebhookAt: null, lastError: null,
  acceptingPayments: false, blockers: [{ code: 'NOT_CONNECTED', message: 'Razorpay is not connected.' }], openPayments: 0,
};
const saved: RzpSetupStatus = {
  ...none, connection: 'CONNECTED', owner: { id: 'r1', name: 'Spice Garden' }, activeGateway: 'RAZORPAY', mode: 'live',
  keyIdMasked: 'rzp_live_****9xYz', webhookUrl: 'https://flavrly.example/api/payments/rzp/webhook/c1',
  webhookEvents: ['payment.captured', 'refund.processed'], blockers: [{ code: 'WEBHOOK_SECRET_MISSING', message: 'The webhook signing secret is missing.' }],
};
const ready: RzpSetupStatus = { ...saved, webhookSecretSet: true, lastWebhookAt: '2026-12-27T06:30:00.000Z', acceptingPayments: true, blockers: [] };
const view = (status: RzpSetupStatus) => renderToStaticMarkup(h(SetupView, { status, restaurantId: 'r1', reload: async () => {} }));

vi.mock('@/server/db', () => ({ prisma: {} }));

afterEach(() => vi.unstubAllGlobals());

describe('money and dates', () => {
  it('formats paise with Indian grouping and never drops them', () => {
    expect(inr(12345678)).toBe('₹1,23,456.78');
    expect(inr(5)).toBe('₹0.05');
    expect(inr(0)).toBe('₹0.00');
  });
  it('shows India time on any device', () => {
    expect(whenIst('2026-12-27T06:30:00.000Z')).toMatch(/27 Dec 2026.*12:00/);
  });
  it('words a dispute deadline', () => {
    const now = Date.parse('2026-12-27T00:00:00Z');
    expect(deadline('2026-12-27T05:00:00Z', now)).toMatchObject({ urgent: true, text: expect.stringContaining('5 hours left') });
    expect(deadline('2026-12-26T00:00:00Z', now).text).toContain('deadline passed');
    expect(deadline('2027-01-10T00:00:00Z', now)).toMatchObject({ urgent: false, text: expect.stringContaining('14 days left') });
    expect(deadline(null, now).text).toBe('No deadline given');
  });
});

describe('setup', () => {
  it('starts at the keys when nothing is connected', () => {
    expect(firstOpenStep(none)).toBe('keys');
    const html = view(none);
    expect(html).toContain('Razorpay is not connected yet');
    expect(html).toContain('Razorpay is not connected.');
    expect(html).toContain('Fix in step 1');
    expect(html).not.toContain('Disconnect Razorpay');
  });
  it('asks for the webhook next, with the address and events from the server', () => {
    expect(firstOpenStep(saved)).toBe('webhook');
    const html = view(saved);
    expect(html).toContain('connected, but not taking payments');
    expect(html).toContain(saved.webhookUrl!);
    expect(html).toContain('payment.captured');
    expect(html).toContain('Fix in step 3');
  });
  it('gives a restaurant that leaves its parent its own webhook address', () => {
    const parent = { ...saved, webhookUrl: 'https://flavrly.example/api/payments/rzp/webhook/parent' };
    expect(ownWebhookUrl({ ...parent, inherited: true }, 'child')).toBe('https://flavrly.example/api/payments/rzp/webhook/child');
    expect(ownWebhookUrl(parent, 'parent')).toBe(parent.webhookUrl);
  });
  it('is ready only when the server says so, and never claims website approval', () => {
    expect(stepStates(ready)).toEqual({ keys: 'done', test: 'done', webhook: 'done', secret: 'done', website: 'check', ready: 'done' });
    expect(stepStates({ ...ready, acceptingPayments: false }).ready).toBe('todo');
    expect(view(ready)).toContain('Customers can pay with Razorpay');
  });
  it('step states agree with the readiness rows and with the fix links', () => {
    const failed: RzpSetupStatus = { ...ready, connection: 'FAILED', acceptingPayments: false, blockers: [{ code: 'KEYS_FAILED', message: 'x' }] };
    const variants: RzpSetupStatus[] = [
      none, saved, ready, failed, { ...ready, mode: 'test' }, { ...ready, lastWebhookAt: null },
      { ...saved, lastWebhookAt: ready.lastWebhookAt }, { ...ready, mode: 'test', acceptingPayments: false, blockers: [{ code: 'TEST_KEYS_IN_PRODUCTION', message: 'x' }] },
    ];
    for (const s of variants) {
      expect(stepStates(s).ready === 'done').toBe(readiness(s).every((row) => row.ok));
      for (const b of s.blockers) {
        expect(stepStates(s)[BLOCKER_STEP[b.code]!]).not.toBe('done');
        expect(firstOpenStep(s)).toBe(BLOCKER_STEP[b.code]);
      }
    }
    // Added in Razorpay, but only a first message proves it.
    expect(stepStates({ ...ready, lastWebhookAt: null }).webhook).toBe('check');
    expect(readiness(failed)[0]).toEqual({ ok: false, text: 'Razorpay does not accept the saved keys' });
    expect(readiness({ ...failed, inherited: true, owner: { id: 'p', name: 'Bowl Group' } })[0].text).toBe('Razorpay does not accept the keys of Bowl Group');
  });
  it('warns that typed keys are lost when the page is left', () => {
    expect(view({ ...ready, connection: 'FAILED', blockers: [{ code: 'KEYS_FAILED', message: 'x' }] })).toContain('or you will need to paste them again');
  });
  it('does not present test mode as live', () => {
    const html = view({ ...ready, mode: 'test' });
    expect(html).toContain('Razorpay is working in Test Mode');
    expect(html).not.toContain('Customers can pay with Razorpay');
    expect(html).toContain('Test: no real money');
  });
  it('names the parent account, and does not offer to edit or disconnect it', () => {
    const html = view({ ...saved, inherited: true, owner: { id: 'p', name: 'Bowl Group' } });
    expect(html).toContain('Bowl Group&#x27;s Razorpay account. This restaurant uses their connection.');
    expect(html).toContain('Ask Bowl Group to fix this');
    expect(html).not.toContain('Disconnect Razorpay');
  });
  it('says so when Razorpay is connected but PhonePe takes the payments', () => {
    expect(view({ ...ready, activeGateway: 'PHONEPE' })).toContain('Razorpay is connected but not used for new payments');
  });
  it('offers a fix step for blockers the restaurant can clear, and another way out for the rest', () => {
    expect(BLOCKER_STEP.KEYS_FAILED).toBe('test');
    const html = view({ ...saved, blockers: [
      { code: 'TEST_KEYS_IN_PRODUCTION', message: 'Live keys needed.' },
      { code: 'PHONEPE_ACTIVE', message: 'Another gateway goes first.' },
      { code: 'PAYMENTS_PAUSED', message: 'Paused.' },
    ] });
    expect(html).toContain('Live keys needed.');
    expect(html).toContain('Fix in step 5');
    expect(html).toContain('Open payment gateways');
    expect(html).toContain('Contact Flavrly support');
  });
  it('warns with the number of open payments', () => {
    expect(disconnectWarning(0)).toBe('No payments are open right now.');
    expect(disconnectWarning(1)).toContain('1 payment is still open');
    expect(disconnectWarning(4)).toContain('4 payments are still open');
  });
  it('announces loading', () => {
    expect(renderToStaticMarkup(h(RazorpaySetup, { restaurantId: 'r1', scope: 'admin' }))).toContain('Checking your Razorpay connection');
  });
});

describe('console', () => {
  const pay: RzpPaymentRow = {
    id: 'p1', orderId: 'o1', orderCode: 'ORD-1', restaurantName: 'Spice Garden', status: 'CAPTURED', extra: true, amountPaise: 45050,
    feePaise: null, refundedPaise: 0, gatewayPaymentId: null, settlementUtr: null, error: null, createdAt: '2026-12-27T06:30:00.000Z',
  };
  const recheck = (id: string) => `recheck ${id}`;
  const html = (cell: unknown) => renderToStaticMarkup(h('div', null, cell as string));

  it('flags money that must go back, and leaves unknown fees blank', () => {
    const [row] = table('payments', [pay], 'admin', recheck).rows;
    expect(html(row.cells.status)).toContain('must go back');
    expect(row.cells.fee).toBeUndefined();
    const [returned] = table('payments', [{ ...pay, refundedPaise: 45050 }], 'admin', recheck).rows;
    expect(html(returned.cells.status)).toContain('sent back');
  });
  it('offers rechecks to the platform only, and only on unfinished rows', () => {
    const refund: RzpRefundRow = { id: 'f1', orderId: 'o', orderCode: 'ORD-1', restaurantName: 'R', status: 'PENDING', amountPaise: 100, gatewayRefundId: null, arn: null, error: null, canRetry: false, createdAt: pay.createdAt };
    expect(table('refunds', [refund], 'admin', recheck).columns.map((c) => c.key)).not.toContain('action');
    const rows = table('refunds', [refund, { ...refund, id: 'f2', status: 'COMPLETED' }], 'platform', recheck).rows;
    expect(rows.map((r) => r.cells.action)).toEqual(['recheck f1', undefined]);
    const action = (id: string, again?: boolean) => `${again ? 'send again' : 'recheck'} ${id}`;
    expect(table('refunds', [{ ...refund, status: 'FAILED', canRetry: true }], 'platform', action).rows[0].cells.action).toBe('send again f1');
    expect(html(rows[0].cells.status)).toContain('Sent, waiting for confirmation');
  });
  it('flags dead-lettered events, and says when all is clear', () => {
    const clear = { openDisputes: 0, nextDisputeDeadline: null, failedRefunds: 0, extraCaptures: 0, amountMismatches: 0, paidCashToo: 0, deadLetteredEvents: 0 };
    const show = () => {};
    expect(renderToStaticMarkup(h(AttentionSummary, { data: clear, scope: 'admin', show }))).toContain('Nothing needs your attention');
    const dead = renderToStaticMarkup(h(AttentionSummary, { data: { ...clear, deadLetteredEvents: 2 }, scope: 'platform', show }));
    expect(dead).toContain('Razorpay messages not processed');
    expect(dead).not.toContain('Refunds that failed');
    for (const scope of ['admin', 'platform'] as const) {
      const wrong = renderToStaticMarkup(h(AttentionSummary, { data: { ...clear, amountMismatches: 1 }, scope, show }));
      expect(wrong).toContain('Wrong amount taken');
      expect(wrong).toContain('refund it there');
    }
  });
  it('shows the restaurant filter to the platform only', () => {
    const restaurants = [{ id: 'r1', name: 'Spice Garden' }];
    expect(renderToStaticMarkup(h(RazorpayConsole, { scope: 'platform', restaurants }))).toContain('All restaurants');
    expect(renderToStaticMarkup(h(RazorpayConsole, { scope: 'admin' }))).not.toContain('All restaurants');
  });
  it('treats an unclear recheck as no change', () => {
    expect(recheckMessage('UNKNOWN')).toContain('Nothing changed');
  });
});

describe('refund panel', () => {
  const order = (credentialOwnerId: string | null, refunds: { amount: number; status: string }[] = [], over: object = {}) =>
    ({ id: 'o1', status: 'CANCELLED', total: '500.50', paymentMethod: 'RAZORPAY', payments: [{ status: 'CAPTURED', providerName: 'razorpay', credentialOwnerId, gatewayPaymentId: 'pay_1' }], refunds, ...over });
  const by = (providerName: string | null, over: object = {}) => order(null, [], { payments: [{ status: 'CAPTURED', providerName, providerRef: 'ref' }], ...over });
  const panel = (o: ReturnType<typeof order>) => renderToStaticMarkup(h(RefundPanel, { order: o, onDone: () => {} }));

  it('knows who collected the money', () => {
    expect(collectedBy(order('r1'))).toBe('RESTAURANT');
    expect(collectedBy(order('platform'))).toBe('FLAVRLY');
    expect(collectedBy(order(null))).toBe('UNKNOWN');
    expect(collectedBy(by('phonepe'))).toBe('UNKNOWN');
    expect(collectedBy(by('cod'))).toBe('CASH');
    expect(collectedBy(by('wallet'))).toBe('WALLET');
    expect(collectedBy(by('mock'))).toBe('NO_GATEWAY');
    expect(collectedBy({ paymentMethod: 'COD', payments: [] })).toBe('CASH');
    expect(collectedBy({ paymentMethod: 'RAZORPAY', payments: [] })).toBe('UNPAID');
  });
  it('preselects the original payment whenever it can be used, whoever holds the money', () => {
    for (const o of [order('r1'), order('platform'), order(null), by('phonepe')]) expect(panel(o)).toContain('Refund ₹500.50 to original payment');
    for (const o of [order(null), by('phonepe')]) expect(panel(o)).toContain('no record of whose account');
    expect(panel(by('cod'))).toContain('Refund ₹500.50 to wallet');
  });
  it('makes the operator choose when no payment is recorded', () => {
    const unpaid = order('r1', [], { payments: [] });
    expect(panel(unpaid)).not.toContain('checked=""');
    expect(panel(unpaid)).toMatch(/<button[^>]* disabled=""[^>]*>.*Choose where to send the money/);
  });
  it('offers only what the server accepts', () => {
    expect(destinations(order(null))).toEqual(['ORIGINAL_PAYMENT', 'WALLET']);
    expect(destinations(by('phonepe'))).toEqual(['ORIGINAL_PAYMENT', 'WALLET']);
    expect(destinations(by('youpi'))).toEqual(['ORIGINAL_PAYMENT']);
    for (const p of ['cod', 'wallet']) expect(destinations(by(p))).toEqual(['WALLET']);
    expect(destinations({ payments: [] })).toEqual(['WALLET']);
  });
  it('says what is true for cash and wallet orders', () => {
    for (const o of [by('cod'), by('wallet', { status: 'DELIVERED', total: 0, walletApplied: '120' })]) expect(panel(o)).not.toContain('no record of whose account');
    expect(panel(by('cod'))).toContain('This is a cash order');
    expect(panel(by('wallet', { status: 'DELIVERED', total: 0, walletApplied: '120' }))).toContain('Refund ₹120.00 to wallet');
    expect(panel(by('wallet', { total: 0, walletApplied: '120' }))).toContain('puts that money back by itself');
  });
  it('keeps pending apart from refunded, and ignores failed refunds in the balance', () => {
    expect(panel(order('r1', [{ amount: 500.5, status: 'PENDING' }]))).toContain('once every refund above is confirmed');
    expect(panel(order('r1', [{ amount: 500.5, status: 'COMPLETED' }]))).toContain('Fully refunded');
    expect(panel(order('r1', [{ amount: 500.5, status: 'FAILED' }]))).toContain('Refund ₹500.50');
    expect(resultText('PENDING', 'ORIGINAL_PAYMENT', '₹1.00')).toContain('not final yet');
    expect(resultText('FAILED', 'ORIGINAL_PAYMENT', '₹1.00')).toContain('No money was returned');
  });
});

describe('settlements: who holds the money', () => {
  const line = (over: object) => computeSettlementLine({
    id: 'o', code: 'ORD-9', placedAt: new Date('2026-12-20'), status: 'DELIVERED', paymentMethod: 'RAZORPAY', fulfillmentType: 'DELIVERY', discountConstruct: 'None',
    subtotal: 1000, packagingFee: 0, deliveryFee: 0, discountAmount: 0, signupBonusApplied: 0, taxAmount: 0, ...over,
  } as Parameters<typeof computeSettlementLine>[0], { commissionPct: 10, paymentFeePct: 2 });
  const summary = { directToMerchantOrders: 0, needsCheckOrders: 0, cashPendingOrders: 0, payoutHeld: 0, collectedByMerchant: 0, commissionReceivable: 0 };
  const html = (over: object, lines: ReturnType<typeof line>[]) =>
    renderToStaticMarkup(h(WhoHoldsMoney, { report: { summary: { ...summary, ...over }, lines } as unknown as Parameters<typeof WhoHoldsMoney>[0]['report'] }));

  it('stays out of the way when Flavrly collected everything', () => {
    expect(html({}, [line({})])).toBe('');
  });
  it('tells the operator not to pay twice', () => {
    const out = html({ directToMerchantOrders: 1, collectedByMerchant: 1000, commissionReceivable: 138 }, [line({ directToMerchant: true })]);
    expect(out).toContain('₹1,000.00');
    expect(out).toContain('do not pay them out again');
  });
  it('lists orders held back until someone checks who collected them', () => {
    const held = { ...line({}), needsCheck: true, payoutHeld: 862 };
    const out = html({ needsCheckOrders: 1, payoutHeld: 862 }, [held, line({ id: 'o2', code: 'ORD-10' })]);
    expect(out).toContain('1 order needs an ownership check');
    expect(out).toContain('₹862.00');
    expect(out).toContain('ORD-9');
    expect(out).not.toContain('ORD-10');
  });
});

describe('getJson', () => {
  it('turns failures into plain sentences', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('x', { status: 403 }))
      .mockResolvedValueOnce(new Response('{"error":"Key is wrong"}', { status: 422 }))
      .mockResolvedValueOnce(new Response('<html>stack</html>', { status: 500 }))
      .mockRejectedValueOnce(new TypeError('fetch failed')));
    await expect(getJson('/a')).rejects.toThrow('does not have access');
    await expect(getJson('/a')).rejects.toThrow('Key is wrong');
    await expect(getJson('/a')).rejects.toThrow('wrong on our side');
    await expect(getJson('/a')).rejects.toThrow('internet connection');
  });
});

describe('Test Mode screen', () => {
  const blank: RzpTestStatus = {
    keyIdMasked: null, webhookUrl: 'https://flavrly.example/api/payments/rzp/webhook/test_r1', webhookEvents: ['payment.captured'],
    checks: (['keys', 'payment', 'webhook', 'refund', 'refundWebhook', 'link'] as const).map((id) => ({ id, ok: false })), payments: [],
  };
  const show = (status: RzpTestStatus, onGoLive?: () => void) =>
    renderToStaticMarkup(h(TestModeView, { status, url: '/t', paymentsUrl: () => '/p', reload: async () => {}, onStatus: () => {}, onGoLive }));
  it('asks for keys first and offers live mode only when every check passed', () => {
    expect(show(blank, () => {})).not.toMatch(/Make a test payment|Continue to Live Mode/);
    const some = { ...blank, keyIdMasked: 'rzp_test_xx' };
    expect(show(some)).toContain(some.webhookUrl);
    expect(show(some, () => {})).not.toContain('Continue to Live Mode');
    expect(show({ ...some, checks: some.checks.map((c) => ({ ...c, ok: true })) }, () => {})).toContain('Continue to Live Mode');
  });
  it('offers a refund only for what is left of a paid test', () => {
    const p = { id: 'a', kind: 'CHECKOUT' as const, status: 'PAID' as const, amountPaise: 1000, refundedPaise: 400, refundStatus: 'COMPLETED' as const, gatewayPaymentId: 'pay_1', linkUrl: null, createdAt: '2026-12-28T06:30:00.000Z' };
    const html = (x: object) => show({ ...blank, keyIdMasked: 'k', payments: [{ ...p, ...x }] }).replace(/\s/g, ' ');
    expect(html({})).toMatch(/Refund ₹ ?6\.00/);
    expect(html({ refundedPaise: 1000 })).not.toMatch(/Refund ₹/);
    expect(html({ status: 'FAILED', refundedPaise: 0, refundStatus: null })).not.toMatch(/Refund ₹/);
  });
  it('reads rupees exactly', () => {
    expect(['10', '1.01', '10000', '0.5', '10001', '1.234', 'x', ''].map(toPaise)).toEqual([1000, 101, 1000000, null, null, null, null, null]);
  });
  it('the demo site is ready on test keys', () => {
    expect(readiness({ ...ready, site: 'demo', mode: 'test' }).every((r) => r.ok)).toBe(true);
    expect(readiness({ ...ready, mode: 'test' }).every((r) => r.ok)).toBe(false);
  });
});
