/**
 * Real-Postgres proof for the Razorpay payment path (A1 invariants R1-R7, R12-R17, R19, R20): no payment is
 * lost, taken twice, credited to the wrong order or account, or released on anything but a captured payment.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  return { session: null as unknown, publish: vi.fn(), emails: vi.fn(async (_: { to: string; subject: string; body: string }) => ({ ok: true })) };
});
vi.mock('@/server/realtime', () => ({ publish: h.publish }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: h.emails } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/rider-auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));

import crypto from 'node:crypto';
import { prisma } from '@/server/db';
import { disconnect, testAndSave } from '@/server/integrations';
import { checkoutGateway, paymentProvider } from '@/server/payments';
import { startOnlinePayment } from '@/server/payments/online';
import { razorpaySetupStatus, resolveRazorpayForNew, saveRazorpayKeys } from '@/server/payments/razorpay-creds';
import { captureRazorpayPayment, markOrderPaymentFailed, reconcileRazorpayPayment } from '@/server/payments/reconcile';
import { sweepUnpaidOnlineOrders } from '@/server/jobs/unpaid-online-orders-sweep';
import { runRazorpaySweep } from '@/server/jobs/razorpay-sweep';
import { transitionOrder } from '@/server/orders';
import { POST as webhookRoute } from '@/app/api/payments/rzp/webhook/[credentialId]/route';
import { POST as callbackRoute } from '@/app/api/payments/rzp/callback/route';
import { GET as statusRoute } from '@/app/api/payments/rzp/status/route';
import { POST as verifyRoute } from '@/app/api/payments/verify/route';
import { GET as doorStatus, POST as doorPay } from '@/app/api/rider/assignments/[id]/collect-online/route';
import { uid } from './fixtures';
import { signedEvent, startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

type Shop = { id: string; branchId: string; keyId: string; secret: string; hook: string };
let rzp: FakeRazorpay;
let customerId = '';

const creds = (tag: string) => ({ keyId: `rzp_test_${tag}`, secret: `s-${tag}`, hook: `w-${tag}` });
async function shop(o: { parentId?: string; connect?: boolean } = {}): Promise<Shop> {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `own-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `rc-${id}`, name: `Shop ${id}`, ownerUserId: owner.id, parentId: o.parentId } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `rcb-${id}`, line1: 'x', city: 'Pune', postalCode: '411001' } });
  const c = creds(id);
  rzp.addKey(c.keyId, c.secret);
  if (o.connect !== false) await saveRazorpayKeys(r.id, { keyId: c.keyId, keySecret: c.secret, webhookSecret: c.hook }, {});
  return { id: r.id, branchId: b.id, ...c };
}
async function newOrder(s: Shop, o: { method?: string; status?: string; rupees?: number } = {}) {
  const total = o.rupees ?? 300;
  return prisma.order.create({
    data: { code: `RC-${uid()}`, branchId: s.branchId, customerId, subtotal: total, total, paymentMethod: (o.method ?? 'RAZORPAY') as never, status: (o.status ?? 'PAYMENT_PENDING') as never },
  });
}
/** An order with its checkout open. */
async function opened(s: Shop, rupees?: number) {
  const order = await newOrder(s, { rupees });
  const session = await startOnlinePayment(order.id);
  return { orderId: order.id, session, paymentId: session.paymentId, rzpOrder: session.providerOrderId };
}
const send = (owner: string, event: string, payload: Record<string, unknown>, secret: string, id?: string) => {
  const { body, headers } = signedEvent(event, payload, secret, id);
  return webhookRoute(new Request('http://x', { method: 'POST', body, headers }), { params: Promise.resolve({ credentialId: owner }) });
};
const verify = (orderId: string, rzpOrder: string, payId: string, secret: string) =>
  verifyRoute(
    new Request('http://x', {
      method: 'POST',
      body: JSON.stringify({ orderId, providerOrderId: rzpOrder, providerPaymentId: payId, signature: crypto.createHmac('sha256', secret).update(`${rzpOrder}|${payId}`).digest('hex') }),
    }) as never,
  );
const status = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
const payments = (orderId: string) => prisma.payment.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
const payment = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });
const releases = (orderId: string) => prisma.orderStatusEvent.count({ where: { orderId, status: 'RECEIVED' } });
const event = (id: string) => prisma.paymentWebhookEvent.findFirstOrThrow({ where: { providerEventId: { endsWith: `:${id}` } } });
const makeDue = (paymentId: string) => prisma.$executeRaw`UPDATE "Payment" SET "updatedAt" = now() - interval '2 days' WHERE "id" = ${paymentId}`;
const ageOrder = async (orderId: string, hours: number) => {
  const past = new Date(Date.now() - hours * 3_600_000);
  await prisma.order.update({ where: { id: orderId }, data: { createdAt: past } });
  await prisma.orderStatusEvent.updateMany({ where: { orderId }, data: { createdAt: past } });
  await prisma.payment.updateMany({ where: { orderId }, data: { createdAt: past } });
};
const statusAnswer = async (orderId: string) => (await (await statusRoute(new Request(`http://x/?orderId=${orderId}`) as never)).json()).state;

beforeAll(async () => {
  rzp = await startFakeRazorpay();
  customerId = (await prisma.user.create({ data: { name: 'Asha', phone: `+9198${Date.now() % 1e8}`, email: `c-${uid()}@test.invalid` } })).id;
  await prisma.user.create({ data: { role: 'SUPER_ADMIN', email: `sa-${uid()}@test.invalid` } });
});
afterAll(() => rzp.close());
beforeEach(() => {
  vi.unstubAllEnvs();
  rzp.recover();
  rzp.allowCapture(true);
  rzp.refundsSettleAs('processed');
  h.emails.mockClear();
  h.publish.mockClear();
  h.session = { user: { id: customerId, role: 'CUSTOMER' } };
});

describe('opening a checkout', () => {
  it('records whose account and key, sends no customer details to Razorpay, and prefills the form', async () => {
    const s = await shop();
    const { orderId, session, paymentId, rzpOrder } = await opened(s);
    expect(session).toMatchObject({ providerName: 'razorpay', publicKey: s.keyId, amount: 300, prefill: { name: 'Asha' } });
    expect(session.callbackUrl).toContain('/api/payments/rzp/callback');
    expect(await payment(paymentId)).toMatchObject({ credentialOwnerId: s.id, gatewayKeyId: s.keyId, providerRef: rzpOrder, status: 'PENDING' });
    expect(rzp.order(rzpOrder)).toMatchObject({ amount: 30000, receipt: paymentId, notes: { orderId, paymentId } });
    expect(JSON.stringify(rzp.order(rzpOrder))).not.toMatch(/\+91|Asha|test\.invalid/);
  });

  it('R19: five tabs and a later retry share one Razorpay order', async () => {
    const s = await shop();
    const order = await newOrder(s);
    const before = rzp.count('POST /orders');
    const all = await Promise.all(Array.from({ length: 5 }, () => startOnlinePayment(order.id)));
    all.push(await startOnlinePayment(order.id));
    expect(new Set(all.map((x) => x.providerOrderId)).size).toBe(1);
    expect(rzp.count('POST /orders') - before).toBe(1);
    expect(await payments(order.id)).toHaveLength(1);
  });

  it('gateway failure: fixed text, the attempt is closed, and the next try works', async () => {
    const s = await shop();
    const order = await newOrder(s);
    rzp.fail('POST /orders', 'accept-then-drop');
    await expect(startOnlinePayment(order.id)).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/No money was taken/) });
    expect((await payments(order.id))[0].status).toBe('FAILED');
    expect((await startOnlinePayment(order.id)).providerOrderId).toMatch(/^order_/);
  });

  it('paid without us hearing: Pay now finds the payment instead of charging again', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    rzp.pay(rzpOrder);
    await expect(startOnlinePayment(orderId)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/already paid/) });
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('the kill switch stops new sessions but not payments already started', async () => {
    const s = await shop();
    const { orderId, rzpOrder, paymentId } = await opened(s);
    vi.stubEnv('RAZORPAY_NEW_PAYMENTS_DISABLED', 'true');
    expect(await checkoutGateway(s.id)).toBeNull();
    expect((await razorpaySetupStatus(s.id)).blockers.map((b) => b.code)).toEqual(['PAYMENTS_PAUSED']);
    await expect(startOnlinePayment((await newOrder(s)).id)).rejects.toMatchObject({ status: 503 });
    rzp.pay(rzpOrder);
    expect((await reconcileRazorpayPayment(paymentId, 't')).state).toBe('CAPTURED');
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('R17: test keys are refused at the production checkout', async () => {
    const s = await shop();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DEMO_MODE', '');
    expect(await checkoutGateway(s.id)).toBeNull();
    await expect(paymentProvider(s.id)).rejects.toThrow(/cannot take new payments/);
    expect((await razorpaySetupStatus(s.id)).blockers.map((b) => b.code)).toEqual(['TEST_KEYS_IN_PRODUCTION']);
    vi.stubEnv('DEMO_MODE', 'true');
    expect(await checkoutGateway(s.id)).toBe('RAZORPAY');
  });
});

describe('recording a payment', () => {
  it('R1: webhook, browser, callback and job at once: one capture, one release', async () => {
    const s = await shop();
    const { orderId, rzpOrder, paymentId } = await opened(s);
    const pay = rzp.pay(rzpOrder);
    await Promise.all([
      ...Array.from({ length: 4 }, () => send(s.id, 'payment.captured', { payment: pay }, s.hook)),
      ...Array.from({ length: 4 }, () => verify(orderId, rzpOrder, pay.id, s.secret)),
      callbackRoute(new Request(`http://x/?orderId=${orderId}`, { method: 'POST' }) as never),
      reconcileRazorpayPayment(paymentId, 'sweep'),
    ]);
    expect(await payments(orderId)).toMatchObject([{ status: 'CAPTURED', gatewayPaymentId: pay.id, gatewayFeePaise: pay.fee, gatewayTaxPaise: pay.tax, extraCapturedAt: null }]);
    expect(await status(orderId)).toBe('RECEIVED');
    expect(await releases(orderId)).toBe(1);
    expect(rzp.refundsOf(pay.id)).toHaveLength(0);
  });

  it('R2: two attempts paid at the same moment: one pays the order, the other goes back once', async () => {
    const s = await shop();
    const first = await opened(s);
    // A second attempt on the same order, as left behind by a changed key or an older release.
    const second = await prisma.payment.create({ data: { orderId: first.orderId, method: 'RAZORPAY', amount: 300, providerName: 'razorpay', credentialOwnerId: s.id, gatewayKeyId: s.keyId } });
    const { razorpayRequest } = await import('@/server/payments/razorpay-api');
    const o2 = await razorpayRequest<{ id: string }>({ keyId: s.keyId, keySecret: s.secret }, 'POST', '/orders', { body: { amount: 30000, currency: 'INR', receipt: second.id } });
    await prisma.payment.update({ where: { id: second.id }, data: { providerRef: o2.id } });
    const a = rzp.pay(first.rzpOrder);
    const b = rzp.pay(o2.id);
    await Promise.all([reconcileRazorpayPayment(first.paymentId, 't'), reconcileRazorpayPayment(second.id, 't'), reconcileRazorpayPayment(second.id, 't')]);
    await runRazorpaySweep();
    const rows = await payments(first.orderId);
    expect(rows.filter((p) => p.status === 'CAPTURED')).toHaveLength(1);
    expect(rows.filter((p) => p.extraCapturedAt)).toHaveLength(1);
    expect([...rzp.refundsOf(a.id), ...rzp.refundsOf(b.id)]).toMatchObject([{ amount: 30000 }]);
    expect(await status(first.orderId)).toBe('RECEIVED');
    expect(await statusAnswer(first.orderId)).toBe('PAID');
  });

  it('two payments on one Razorpay order: the second is kept apart and refunded', async () => {
    const s = await shop();
    const { orderId, rzpOrder, paymentId } = await opened(s);
    const a = rzp.pay(rzpOrder);
    const b = rzp.pay(rzpOrder);
    await reconcileRazorpayPayment(paymentId, 't');
    expect(await payments(orderId)).toHaveLength(2);
    expect(rzp.refundsOf(a.id).length + rzp.refundsOf(b.id).length).toBe(1);
  });

  it('manual-capture account: an authorised payment is captured, then released', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const pay = rzp.pay(rzpOrder, { status: 'authorized' });
    await send(s.id, 'payment.authorized', { payment: pay }, s.hook);
    expect(rzp.count('POST /payments/:id/capture')).toBeGreaterThan(0);
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('R6: authorised only, wrong amount, wrong currency: never released, whatever is signed', async () => {
    const s = await shop();
    for (const o of [{ status: 'authorized' as const }, { amount: 100 }, { currency: 'USD' }]) {
      rzp.allowCapture(false);
      const { orderId, rzpOrder, paymentId } = await opened(s);
      const pay = rzp.pay(rzpOrder, o);
      expect((await verify(orderId, rzpOrder, pay.id, s.secret)).status).toBe(202);
      await send(s.id, 'payment.captured', { payment: { ...pay, status: 'captured', amount: 30000, currency: 'INR' } }, s.hook);
      expect(await status(orderId)).toBe('PAYMENT_PENDING');
      expect((await payment(paymentId)).status).not.toBe('CAPTURED');
    }
    expect(h.emails.mock.calls.filter(([m]) => /does not match/.test(m.subject)).length).toBeGreaterThan(0);
  });

  it('R6: a payment of one order cannot pay another', async () => {
    const s = await shop();
    const cheap = await opened(s);
    const dear = await opened(s);
    const pay = rzp.pay(cheap.rzpOrder);
    expect((await verify(dear.orderId, dear.rzpOrder, pay.id, s.secret)).status).toBe(202);
    const facts = { gatewayPaymentId: pay.id, gatewayOrderId: cheap.rzpOrder, amountPaise: 30000, currency: 'INR', feePaise: null, taxPaise: null, source: 't' };
    expect((await captureRazorpayPayment(dear.paymentId, facts)).outcome).toBe('MISMATCH');
    expect(await status(dear.orderId)).toBe('PAYMENT_PENDING');
  });

  it('R14: webhook first, browser second: the browser still hears success', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const pay = rzp.pay(rzpOrder);
    await send(s.id, 'order.paid', { payment: pay, order: { id: rzpOrder } }, s.hook);
    const res = await verify(orderId, rzpOrder, pay.id, s.secret);
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
  });

  it('the callback trusts nothing in the form and always lands on the status page', async () => {
    const s = await shop();
    const { orderId } = await opened(s);
    const res = await callbackRoute(new Request(`http://x/?orderId=${orderId}`, { method: 'POST', body: new URLSearchParams({ razorpay_payment_id: 'pay_x' }) }) as never);
    expect([res.status, res.headers.get('location')]).toEqual([303, `/checkout/payment-status?orderId=${orderId}`]);
    expect(await status(orderId)).toBe('PAYMENT_PENDING');
    expect((await callbackRoute(new Request('http://x/?orderId=//evil.test', { method: 'POST' }) as never)).headers.get('location')).toBe('/orders');
  });

  it('callback: a valid or a forged signature changes nothing, only what Razorpay says counts', async () => {
    const s = await shop();
    const back = (orderId: string, rzpOrder: string, payId: string, secret: string) =>
      callbackRoute(new Request(`http://x/?orderId=${orderId}`, { method: 'POST', body: new URLSearchParams({
        razorpay_order_id: rzpOrder, razorpay_payment_id: payId, razorpay_signature: crypto.createHmac('sha256', secret).update(`${rzpOrder}|${payId}`).digest('hex'),
      }) }) as never);
    const paidElsewhere = await opened(s);
    const otherPay = rzp.pay(paidElsewhere.rzpOrder);
    for (const secret of [s.secret, 'forged']) {
      const { orderId, rzpOrder, paymentId } = await opened(s);
      // Not paid: an invented payment, and the real payment of another order.
      for (const payId of ['pay_invented', otherPay.id]) {
        expect((await back(orderId, rzpOrder, payId, secret)).status).toBe(303);
        expect([await status(orderId), (await payment(paymentId)).status]).toEqual(['PAYMENT_PENDING', 'PENDING']);
      }
      // Paid: released once, however often the form is sent.
      const pay = rzp.pay(rzpOrder);
      await Promise.all([back(orderId, rzpOrder, pay.id, secret), back(orderId, rzpOrder, pay.id, secret)]);
      expect([await status(orderId), (await payment(paymentId)).status, await releases(orderId)]).toEqual(['RECEIVED', 'CAPTURED', 1]);
    }
    expect(await status(paidElsewhere.orderId)).toBe('PAYMENT_PENDING');
  });

  it('the status answer: unpaid, confirming while Razorpay is unreachable, paid; owner only', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    expect(await statusAnswer(orderId)).toBe('UNPAID');
    rzp.pay(rzpOrder);
    rzp.fail('GET /orders/:id/payments', '500', 9);
    expect(await statusAnswer(orderId)).toBe('CONFIRMING');
    rzp.recover();
    expect(await statusAnswer(orderId)).toBe('PAID');
    h.session = { user: { id: 'someone-else', role: 'CUSTOMER' } };
    expect((await statusRoute(new Request(`http://x/?orderId=${orderId}`) as never)).status).toBe(404);
  });
});

describe('webhooks', () => {
  it('R3: a child outlet paid through the parent account is confirmed by the parent webhook', async () => {
    const parent = await shop();
    const child = await shop({ parentId: parent.id, connect: false });
    const { orderId, rzpOrder, paymentId } = await opened(child);
    expect((await payment(paymentId)).credentialOwnerId).toBe(parent.id);
    expect((await send(parent.id, 'payment.captured', { payment: rzp.pay(rzpOrder) }, parent.hook)).status).toBe(200);
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('R4: Razorpay unreachable while processing: the event waits and the job finishes it', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const pay = rzp.pay(rzpOrder);
    rzp.fail('GET /orders/:id/payments', '500', 9);
    expect((await send(s.id, 'payment.captured', { payment: pay }, s.hook, 'evt_r4' + orderId)).status).toBe(200);
    expect(await status(orderId)).toBe('PAYMENT_PENDING');
    const ev = await event('evt_r4' + orderId);
    expect(ev).toMatchObject({ processed: false, attempts: 1 });
    rzp.recover();
    await prisma.paymentWebhookEvent.update({ where: { id: ev.id }, data: { nextAttemptAt: new Date(0) } });
    await runRazorpaySweep();
    expect((await event('evt_r4' + orderId)).processed).toBe(true);
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('R4: a redelivery of an unfinished event is processed, of a finished one ignored', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const pay = rzp.pay(rzpOrder);
    rzp.fail('GET /orders/:id/payments', '500', 9);
    await send(s.id, 'payment.captured', { payment: pay }, s.hook, 'evt_re' + orderId);
    rzp.recover();
    await send(s.id, 'payment.captured', { payment: pay }, s.hook, 'evt_re' + orderId);
    expect(await status(orderId)).toBe('RECEIVED');
    expect(await (await send(s.id, 'payment.captured', { payment: pay }, s.hook, 'evt_re' + orderId)).json()).toMatchObject({ deduped: true });
  });

  it('an event that keeps failing is set aside and operators are told', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const id = 'evt_dead' + orderId;
    rzp.fail('GET /orders/:id/payments', '500', 99);
    await send(s.id, 'payment.captured', { payment: rzp.pay(rzpOrder) }, s.hook, id);
    await prisma.paymentWebhookEvent.update({ where: { id: (await event(id)).id }, data: { attempts: 7, nextAttemptAt: new Date(0) } });
    await runRazorpaySweep();
    expect((await event(id)).deadLetteredAt).not.toBeNull();
    expect(h.emails.mock.calls.some(([m]) => /could not be processed/.test(m.subject))).toBe(true);
  });

  it('R12: a restaurant cannot touch another one through its own signed events', async () => {
    const [a, b] = [await shop(), await shop()];
    const { orderId, rzpOrder, paymentId } = await opened(b);
    const pay = rzp.pay(rzpOrder);
    const before = await payment(paymentId);
    await send(a.id, 'payment.captured', { payment: pay }, a.hook);
    await send(a.id, 'refund.processed', { payment: pay, refund: { id: 'rfnd_x', payment_id: pay.id, amount: 30000, status: 'processed' } }, a.hook);
    expect(await payment(paymentId)).toEqual(before);
    expect(await status(orderId)).toBe('PAYMENT_PENDING');
    expect((await send(b.id, 'payment.captured', { payment: pay }, a.hook)).status).toBe(400);
  });

  it('R13: shuffled and repeated events end the same way and nothing goes backwards', async () => {
    const s = await shop();
    for (let round = 0; round < 3; round++) {
      const { orderId, rzpOrder, paymentId } = await opened(s);
      const failed = rzp.pay(rzpOrder, { status: 'failed' });
      const pay = rzp.pay(rzpOrder);
      const events: [string, Record<string, unknown>][] = [
        ['payment.failed', { payment: failed }],
        ['payment.authorized', { payment: { ...pay, status: 'authorized' } }],
        ['payment.captured', { payment: pay }],
        ['order.paid', { payment: pay, order: { id: rzpOrder } }],
        ['payment.failed', { payment: failed }],
      ];
      for (const [name, p] of events.sort(() => Math.random() - 0.5)) await send(s.id, name, p, s.hook);
      expect((await payment(paymentId)).status).toBe('CAPTURED');
      expect(await releases(orderId)).toBe(1);
    }
  });

  it('R20: a forged signature changes nothing, on the webhook and in the browser', async () => {
    const s = await shop();
    const { orderId, rzpOrder, paymentId } = await opened(s);
    const pay = rzp.pay(rzpOrder);
    const [before, events] = [await payment(paymentId), await prisma.paymentWebhookEvent.count()];
    expect((await send(s.id, 'payment.captured', { payment: pay }, 'guess')).status).toBe(400);
    expect((await verify(orderId, rzpOrder, pay.id, 'guess')).status).toBe(400);
    expect(await payment(paymentId)).toEqual(before);
    expect(await prisma.paymentWebhookEvent.count()).toBe(events);
  });

  it('a sale outside Flavrly on the same account is ignored quietly', async () => {
    const s = await shop();
    const { razorpayRequest } = await import('@/server/payments/razorpay-api');
    const o = await razorpayRequest<{ id: string }>({ keyId: s.keyId, keySecret: s.secret }, 'POST', '/orders', { body: { amount: 5000, currency: 'INR', receipt: uid() } });
    await send(s.id, 'payment.captured', { payment: rzp.pay(o.id) }, s.hook, 'evt_other' + o.id);
    expect(await event('evt_other' + o.id)).toMatchObject({ processed: true, error: 'Not a Flavrly payment' });
  });
});

describe('recovery', () => {
  it('R5: a crash between recording the money and releasing the order is healed by the job', async () => {
    const s = await shop();
    const { orderId, rzpOrder, paymentId } = await opened(s);
    const pay = rzp.pay(rzpOrder);
    await prisma.payment.update({ where: { id: paymentId }, data: { status: 'CAPTURED', gatewayPaymentId: pay.id } });
    await runRazorpaySweep();
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('a crash before our row learned its Razorpay order: the webhook finds it by our reference', async () => {
    const s = await shop();
    const { orderId, rzpOrder, paymentId } = await opened(s);
    await prisma.payment.update({ where: { id: paymentId }, data: { providerRef: null } });
    await send(s.id, 'payment.captured', { payment: rzp.pay(rzpOrder) }, s.hook);
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('no webhook, no browser: the job finds the payment', async () => {
    const s = await shop();
    const { orderId, rzpOrder, paymentId } = await opened(s);
    rzp.pay(rzpOrder);
    await makeDue(paymentId);
    await runRazorpaySweep();
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('R7: Razorpay unreachable: the unpaid sweep neither fails nor cancels; once it answers, it does', async () => {
    const s = await shop();
    const pending = await opened(s);
    const failed = await opened(s);
    await markOrderPaymentFailed(failed.orderId, 't');
    await ageOrder(pending.orderId, 2);
    await ageOrder(failed.orderId, 30);
    rzp.fail('GET /orders/:id/payments', '500', 9999);
    await sweepUnpaidOnlineOrders({ limit: 500 });
    expect([await status(pending.orderId), await status(failed.orderId)]).toEqual(['PAYMENT_PENDING', 'PAYMENT_FAILED']);
    rzp.recover();
    await sweepUnpaidOnlineOrders({ limit: 500 });
    expect([await status(pending.orderId), await status(failed.orderId)]).toEqual(['PAYMENT_FAILED', 'CANCELLED_BY_ADMIN']);
  });

  it('the unpaid sweep finds a silent payment and releases the order instead of failing it', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    rzp.pay(rzpOrder);
    await ageOrder(orderId, 2);
    await sweepUnpaidOnlineOrders({ limit: 500 });
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('paid after cancellation: recorded, refunded in full once, customer told REFUNDING, order not revived', async () => {
    const s = await shop();
    const { orderId, rzpOrder, paymentId } = await opened(s);
    await transitionOrder(orderId, 'CANCELLED_BY_CUSTOMER');
    const pay = rzp.pay(rzpOrder);
    await Promise.all([reconcileRazorpayPayment(paymentId, 'a'), reconcileRazorpayPayment(paymentId, 'b')]);
    await runRazorpaySweep();
    expect(rzp.refundsOf(pay.id)).toMatchObject([{ amount: 30000 }]);
    expect(await releases(orderId)).toBe(0);
    expect(await statusAnswer(orderId)).toBe('REFUNDING');
  });

  it('cancelled after it was paid: no refund is claimed until one exists, and a finished one is not on its way', async () => {
    const { refundOrder } = await import('@/server/refunds');
    const answer = async (id: string) => (await statusRoute(new Request(`http://x/?orderId=${id}`) as never)).json();
    const { orderId, rzpOrder, paymentId } = await opened(await shop());
    rzp.pay(rzpOrder);
    await reconcileRazorpayPayment(paymentId, 't');
    expect(await answer(orderId)).toEqual({ state: 'PAID' });

    // Cancelled just now: the job waits a minute before it refunds what the cancel itself did not (rzp-cancel-refund.test.ts).
    await transitionOrder(orderId, 'CANCELLED_BY_ADMIN');
    await transitionOrder(orderId, 'REFUND_PENDING');
    await runRazorpaySweep();
    expect([await status(orderId), await prisma.refund.count({ where: { orderId } })]).toEqual(['REFUND_PENDING', 0]);
    expect(await answer(orderId)).toEqual({ state: 'NOT_REFUNDED' });

    rzp.refundsSettleAs('pending');
    const { refundId } = await refundOrder({ orderId, amount: 300, destination: 'ORIGINAL_PAYMENT' } as never);
    expect(await answer(orderId)).toEqual({ state: 'REFUNDING', refundSent: false });
    await prisma.refund.update({ where: { id: refundId }, data: { status: 'FAILED' } });
    expect(await answer(orderId)).toEqual({ state: 'NOT_REFUNDED' });
    await prisma.refund.update({ where: { id: refundId }, data: { status: 'COMPLETED' } });
    expect(await answer(orderId)).toEqual({ state: 'REFUNDING', refundSent: true });
  });

  it('P1-15: failing an order while its capture is being recorded never leaves a paid order failed', async () => {
    const s = await shop();
    for (let i = 0; i < 5; i++) {
      const { orderId, rzpOrder, paymentId } = await opened(s);
      rzp.pay(rzpOrder);
      await Promise.all([markOrderPaymentFailed(orderId, 't'), reconcileRazorpayPayment(paymentId, 't')]);
      expect(await status(orderId)).toBe('RECEIVED');
    }
  });
});

describe('keys', () => {
  it('R15: rotated, disconnected or replaced by another account mid-payment: capture and refund use the original account', async () => {
    const { refundOrder } = await import('@/server/refunds');
    const changes: [string, (s: Shop) => Promise<unknown>][] = [
      ['rotated', async (s) => {
        rzp.addKey(`${s.keyId}n`, 'new', s.keyId);
        rzp.revokeKey(s.keyId);
        await saveRazorpayKeys(s.id, { keyId: `${s.keyId}n`, keySecret: 'new', webhookSecret: 'w-new' }, {});
      }],
      ['disconnected', (s) => disconnect(s.id, 'RAZORPAY')],
      ['other account', async (s) => {
        rzp.addKey(`${s.keyId}o`, 'other');
        await saveRazorpayKeys(s.id, { keyId: `${s.keyId}o`, keySecret: 'other', webhookSecret: 'w-other' }, {});
      }],
    ];
    for (const [name, change] of changes) {
      const s = await shop();
      const { orderId, rzpOrder } = await opened(s);
      await change(s);
      const pay = rzp.pay(rzpOrder);
      // Signed with the secret from before the change, as Razorpay does for retries.
      expect((await send(s.id, 'payment.captured', { payment: pay }, s.hook)).status, name).toBe(200);
      expect(await status(orderId), name).toBe('RECEIVED');
      expect((await verify(orderId, rzpOrder, pay.id, s.secret)).status, name).toBe(200);
      await transitionOrder(orderId, 'CANCELLED_BY_ADMIN');
      await refundOrder({ orderId, amount: 100, destination: 'ORIGINAL_PAYMENT', actorId: null });
      expect(rzp.refundsOf(pay.id), name).toMatchObject([{ amount: 10000 }]);
    }
  });

  it('R16: broken own keys never send money to the parent or the platform account', async () => {
    const parent = await shop();
    const child = await shop({ parentId: parent.id });
    vi.stubEnv('PAYMENT_PROVIDER', 'razorpay');
    vi.stubEnv('RAZORPAY_KEY_ID', parent.keyId);
    vi.stubEnv('RAZORPAY_KEY_SECRET', parent.secret);
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'w');
    await prisma.integrationCredential.update({ where: { restaurantId_provider: { restaurantId: child.id, provider: 'RAZORPAY' } }, data: { configEncrypted: 'garbage' } });
    expect(await resolveRazorpayForNew(child.id, false)).toBeNull();
    expect(await checkoutGateway(child.id)).toBeNull();
    vi.stubEnv('NODE_ENV', 'production'); // elsewhere the mock gateway steps in
    await expect(startOnlinePayment((await newOrder(child)).id)).rejects.toMatchObject({ status: 503 });
    expect(await razorpaySetupStatus(child.id)).toMatchObject({ connection: 'FAILED', blockers: [{ code: 'KEYS_FAILED' }] });
    vi.stubEnv('NODE_ENV', 'test');
    // Disconnected on purpose means "use the parent's".
    await disconnect(child.id, 'RAZORPAY');
    expect((await resolveRazorpayForNew(child.id, false))?.ownerId).toBe(parent.id);
  });

  it('a failed key test leaves the working keys in place; no webhook secret, no saving', async () => {
    const s = await shop();
    const bad = await testAndSave(s.id, 'RAZORPAY', { keyId: 'rzp_test_nope', keySecret: 'nope', webhookSecret: 'x' }).catch((e) => e);
    expect(JSON.stringify(bad)).not.toContain('CONNECTED');
    expect((await resolveRazorpayForNew(s.id, false))?.creds.keyId).toBe(s.keyId);
    await testAndSave(s.id, 'RAZORPAY', { keyId: s.keyId, keySecret: s.secret, webhookSecret: '' }).catch(() => {});
    expect((await resolveRazorpayForNew(s.id, false))?.webhookSecrets[0]).toBe(s.hook);
  });
});

describe('paying a cash order at the door', () => {
  async function door() {
    const s = await shop();
    const order = await newOrder(s, { method: 'COD', status: 'OUT_FOR_DELIVERY' });
    const user = await prisma.user.create({ data: { role: 'RIDER', email: `r-${uid()}@test.invalid` } });
    const rider = await prisma.riderProfile.create({ data: { userId: user.id } as never });
    const a = await prisma.riderAssignment.create({ data: { orderId: order.id, riderId: rider.id } as never });
    await prisma.codCollection.create({ data: { orderId: order.id, riderId: rider.id, amountToCollect: 300 } as never });
    h.session = { user: { id: user.id, role: 'RIDER' } };
    const ctx = { params: Promise.resolve({ id: a.id }) };
    const open = async () => (await doorPay(new Request('http://x', { method: 'POST' }) as never, ctx)).json();
    const poll = async () => (await doorStatus(new Request('http://x') as never, ctx)).json();
    const cod = () => prisma.codCollection.findUniqueOrThrow({ where: { orderId: order.id } });
    return { s, orderId: order.id, open, poll, cod };
  }

  it('opens one page for the order total, and capture closes the cash record with no cash', async () => {
    const d = await door();
    const first = await d.open();
    expect(first.payment.redirectUrl).toMatch(/^https:/);
    expect((await d.open()).payment.providerOrderId).toBe(first.payment.providerOrderId);
    expect(rzp.link(first.payment.providerOrderId)).toMatchObject({ amount: 30000, accept_partial: false });
    expect(await d.poll()).toMatchObject({ state: 'PENDING', indeterminate: false });
    const pay = rzp.payLink(first.payment.providerOrderId);
    await send(d.s.id, 'payment_link.paid', { payment_link: { id: first.payment.providerOrderId, status: 'paid' }, payment: pay }, d.s.hook);
    expect(await d.cod()).toMatchObject({ status: 'COLLECTED', notes: expect.stringContaining('Razorpay') });
    expect(Number((await d.cod()).amountCollected)).toBe(0);
    expect(await d.poll()).toMatchObject({ state: 'COMPLETED' });
    expect(await status(d.orderId)).toBe('OUT_FOR_DELIVERY');
  });

  it('cash taken while the page is open: the job closes the page; if both were paid, operators are told', async () => {
    const d = await door();
    const id = (await d.open()).payment.providerOrderId;
    await prisma.codCollection.update({ where: { orderId: d.orderId }, data: { status: 'COLLECTED', amountCollected: 300 } });
    const [p] = await payments(d.orderId);
    await makeDue(p.id);
    await runRazorpaySweep();
    expect(rzp.link(id).status).toBe('cancelled');

    const both = await door();
    const link = (await both.open()).payment.providerOrderId;
    await prisma.codCollection.update({ where: { orderId: both.orderId }, data: { status: 'COLLECTED', amountCollected: 300 } });
    rzp.payLink(link);
    expect(await both.poll()).toMatchObject({ state: 'COMPLETED' });
    expect(h.emails.mock.calls.some(([m]) => /cash order was also paid/.test(m.subject))).toBe(true);
  });
});
