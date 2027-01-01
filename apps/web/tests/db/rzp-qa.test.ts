/**
 * Independent QA of the Razorpay money path, on real Postgres and through the real route handlers.
 *
 * A strict front stands between the app and the fake gateway. It adds documented behaviour the fake is too kind
 * about (refund idempotency key format, duplicate receipts, ignored idempotency keys), and per-account outages.
 * "Crash" tests make one Postgres write fail with a trigger, so the state left behind is made by product code.
 * No request may leave 127.0.0.1; PhonePe answers are canned.
 *
 * Written against 748ba61, where eight of these failed (Q1-money-qa.md). The last block covers the fixes made after it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  process.env.INTERNAL_CRON_SECRET = 'qa-cron';
  return { session: null as unknown, emails: vi.fn(async (_: { to: string; subject: string; body: string }) => ({ ok: true })) };
});
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: h.emails } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/rider-push', () => ({ sendOrderLostPush: async () => {}, notifyRidersOfNewOrder: vi.fn(async () => undefined) }));
vi.mock('@/server/batch-dispatch', () => ({ maybeOfferAsBatch: vi.fn(async () => undefined) }));
vi.mock('@/server/operating-hours', () => ({ isBranchOpenAt: () => ({ isOpen: true, label: 'Open' }), isScheduledTimeInsideOpenWindow: () => true }));
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/rider-auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));

import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import ExcelJS from 'exceljs';
import { prisma } from '@/server/db';
import { encryptJSON } from '@/server/crypto';
import { invalidateTag } from '@/server/cache';
import { disconnect } from '@/server/integrations';
import { saveRazorpayKeys } from '@/server/payments/razorpay-creds';
import { transitionOrder } from '@/server/orders';
import { markCodCollectedOnDelivery } from '@/server/rider-cod';
import { POST as ordersRoute } from '@/app/api/orders/route';
import { POST as payRoute } from '@/app/api/orders/[id]/pay/route';
import { POST as verifyRoute } from '@/app/api/payments/verify/route';
import { POST as callbackRoute } from '@/app/api/payments/rzp/callback/route';
import { GET as statusRoute } from '@/app/api/payments/rzp/status/route';
import { POST as webhookRoute } from '@/app/api/payments/rzp/webhook/[credentialId]/route';
import { POST as oldWebhookRoute } from '@/app/api/payments/razorpay/webhook/route';
import { POST as minuteJob } from '@/app/api/platform/jobs/razorpay/run/route';
import { POST as unpaidJob } from '@/app/api/platform/jobs/phonepe-reconcile/run/route';
import { POST as refundRoute } from '@/app/api/platform/orders/[id]/route';
import { POST as recheckPayment } from '@/app/api/platform/razorpay/payments/[id]/recheck/route';
import { POST as recheckRefund } from '@/app/api/platform/razorpay/refunds/[id]/recheck/route';
import { razorpayAttention, razorpayListResponse } from '@/server/razorpay/read';
import { POST as retryRefund } from '@/app/api/platform/razorpay/refunds/[id]/retry/route';
import { GET as platformAttention } from '@/app/api/platform/razorpay/attention/route';
import { GET as exportRoute } from '@/app/api/platform/settlements/export/route';
import { GET as doorStatus, POST as doorPay } from '@/app/api/rider/assignments/[id]/collect-online/route';
import { comboDishes, mappedAddress, uid } from './fixtures';
import { signedEvent, startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

type Shop = { id: string; branchId: string; comboId: string; keyId: string; secret: string; hook: string };
type Pay = Record<string, any>;
let rzp: FakeRazorpay;
let customerId = '';
let adminId = '';
const ctx = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
const post = (body?: unknown, headers: Record<string, string> = {}) =>
  new Request('http://x/', { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), headers }) as never;

// ── Strict front ────────────────────────────────────────────────────────────
const front = {
  down: new Map<string, 'drop' | 'hang'>(), // by key id: one account's outage
  lateRefunds: 0, // reply lost, and Razorpay only works on the request a second later
  ignoreIdempotencyKey: false, // R2 section 1.5 R7: not confirmed to work in test mode
  refundError: null as string | null,
  refundPosts: [] as { path: string; key: string; body: Pay }[],
  outside: [] as string[],
  keysUsed: [] as string[],
  onOrderAsk: null as null | ((rzpOrder: string) => Promise<void>), // runs before "which payments has this order" is answered
};
let frontServer: http.Server;
const realFetch = globalThis.fetch;

async function startFront(fakeBase: string) {
  const receipts = new Set<string>();
  frontServer = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const raw = Buffer.concat(chunks).toString();
      const keyId = Buffer.from(String(req.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString().split(':')[0]!;
      front.keysUsed.push(keyId);
      const down = front.down.get(keyId);
      if (down === 'drop') return void req.socket.destroy();
      if (down === 'hang') return;
      const headers: Record<string, string> = { authorization: String(req.headers.authorization), 'content-type': 'application/json' };
      const refuse = (description: string) => {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'BAD_REQUEST_ERROR', description } }));
      };
      const isRefund = req.method === 'POST' && /\/refund$/.test(req.url!);
      if (isRefund) {
        const key = String(req.headers['x-refund-idempotency'] ?? '');
        front.refundPosts.push({ path: req.url!, key, body: JSON.parse(raw) });
        if (!/^[A-Za-z0-9_-]{10,}$/.test(key)) return refuse('Invalid idempotency key');
        if (front.refundError) return refuse(front.refundError);
        if (front.ignoreIdempotencyKey) {
          const receipt = `${req.url}:${JSON.parse(raw).receipt}`;
          if (receipts.has(receipt)) return refuse('Duplicate receipt found for this refund request');
          receipts.add(receipt);
        } else headers['x-refund-idempotency'] = key;
      }
      const asked = req.url!.match(/\/orders\/([^/]+)\/payments/)?.[1];
      if (asked) await front.onOrderAsk?.(asked);
      // Only the path and query come from the request: the host is always the local fake.
      const target = new URL(fakeBase);
      const { pathname, search } = new URL(req.url!, fakeBase);
      target.pathname = pathname;
      target.search = search;
      const forward = () => realFetch(target, { method: req.method, headers, body: raw || undefined });
      if (isRefund && front.lateRefunds > 0) {
        front.lateRefunds--;
        req.socket.destroy();
        setTimeout(() => void forward().catch(() => {}), 1000);
        return;
      }
      try {
        const r = await forward();
        const text = await r.text();
        res.writeHead(r.status, { 'content-type': 'application/json' });
        res.end(text);
      } catch {
        req.socket.destroy();
      }
    });
  });
  await new Promise<void>((r) => frontServer.listen(0, '127.0.0.1', r));
  process.env.RAZORPAY_API_BASE = `http://127.0.0.1:${(frontServer.address() as AddressInfo).port}`;
}

/** Nothing leaves this machine. PhonePe gets a canned "page opened" answer. */
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname === '127.0.0.1') return realFetch(input, init);
  front.outside.push(`${init?.method ?? 'GET'} ${url.pathname}`);
  if (url.hostname.endsWith('.phonepe.com') && url.pathname.endsWith('/oauth/token')) return Response.json({ access_token: 't', expires_at: Math.floor(Date.now() / 1000) + 3600 });
  if (url.hostname.endsWith('.phonepe.com') && url.pathname.endsWith('/checkout/v2/pay')) return Response.json({ orderId: 'OMO1', state: 'PENDING', expireAt: Date.now() + 900_000, redirectUrl: 'https://phonepe.example.test/page' });
  throw new TypeError('blocked by the test: outside localhost');
}) as typeof fetch;

// ── World ───────────────────────────────────────────────────────────────────
async function shop(o: { connect?: boolean; parentId?: string } = {}): Promise<Shop> {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `qo-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `qa-${id}`, name: `QA ${id}`, status: 'ACTIVE', ownerUserId: owner.id, commissionPct: 10, paymentFeePct: 2, parentId: o.parentId } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `qab-${id}`, line1: 'x', city: 'Pune', postalCode: '411001', latitude: 12.9, longitude: 77.6, taxRatePct: 0, packagingFee: 0 as never } });
  const c = await prisma.combo.create({ data: { branchId: b.id, name: 'Thali', slug: `t-${id}`, price: 400 as never, items: await comboDishes(b.id) } });
  const s = { id: r.id, branchId: b.id, comboId: c.id, keyId: `rzp_test_${id}`, secret: `s-${id}`, hook: `w-${id}` };
  rzp.addKey(s.keyId, s.secret);
  if (o.connect !== false) await connect(s);
  return s;
}
async function connect(s: Shop) {
  await saveRazorpayKeys(s.id, { keyId: s.keyId, keySecret: s.secret, webhookSecret: s.hook }, {});
  await invalidateTag(`integration:${s.id}:RAZORPAY`); // as the settings route does
}
const asCustomer = () => void (h.session = { user: { id: customerId, role: 'CUSTOMER', phoneVerified: true } });
const asAdmin = () => void (h.session = { user: { id: adminId, role: 'SUPER_ADMIN' } });

async function newOrder(s: Shop, o: { total?: string; status?: string; method?: string } = {}) {
  const total = o.total ?? '300.00';
  return prisma.order.create({
    data: { code: `QA-${uid()}`, branchId: s.branchId, customerId, subtotal: total, total, fulfillmentType: 'PICKUP', paymentMethod: (o.method ?? 'RAZORPAY') as never, status: (o.status ?? 'PAYMENT_PENDING') as never },
  });
}
async function payNow(orderId: string) {
  asCustomer();
  const res = await payRoute(post(), ctx({ id: orderId }));
  return { status: res.status, body: (await res.json()) as Pay };
}
/** An order whose checkout was opened through the real route. */
async function opened(s: Shop, total?: string) {
  const order = await newOrder(s, { total });
  const { status, body } = await payNow(order.id);
  expect(status, JSON.stringify(body)).toBe(200);
  return { orderId: order.id, paymentId: body.payment.paymentId as string, rzpOrder: body.payment.providerOrderId as string };
}
const send = (s: Pick<Shop, 'id' | 'hook'>, event: string, payload: Pay, id?: string) => {
  const { body, headers } = signedEvent(event, payload, s.hook, id);
  return webhookRoute(new Request('http://x', { method: 'POST', body, headers }), ctx({ credentialId: s.id }));
};
const sendRaw = (ownerId: string, body: string, secret: string, headers: Record<string, string> = {}) =>
  webhookRoute(
    new Request('http://x', { method: 'POST', body, headers: { 'x-razorpay-signature': crypto.createHmac('sha256', secret).update(body).digest('hex'), ...headers } }),
    ctx({ credentialId: ownerId }),
  );
const verify = (s: Shop, orderId: string, rzpOrder: string, payId: string, secret = s.secret) =>
  verifyRoute(post({ orderId, providerOrderId: rzpOrder, providerPaymentId: payId, signature: crypto.createHmac('sha256', secret).update(`${rzpOrder}|${payId}`).digest('hex') }));
const callback = (orderId: string) => callbackRoute(new Request(`http://x/?orderId=${orderId}`, { method: 'POST' }) as never);
async function paid(s: Shop, total?: string) {
  const o = await opened(s, total);
  const pay = rzp.pay(o.rzpOrder);
  await send(s, 'payment.captured', { payment: pay });
  expect(await status(o.orderId)).toBe('RECEIVED');
  return { ...o, pay };
}
async function deliver(orderId: string) {
  for (const s of ['ACCEPTED', 'PREPARING', 'READY', 'DELIVERED'] as const) await transitionOrder(orderId, s);
}
async function refund(orderId: string, amount: number, destination: 'WALLET' | 'ORIGINAL_PAYMENT' = 'ORIGINAL_PAYMENT') {
  asAdmin();
  const res = await refundRoute(post({ amount, destination }), ctx({ id: orderId }));
  return { status: res.status, body: (await res.json()) as Pay };
}
const job = async () => (await (await minuteJob(post({}, { 'x-internal-secret': 'qa-cron' }))).json()) as Pay;

const status = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status as string;
const payments = (orderId: string) => prisma.payment.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
const refunds = (orderId: string) => prisma.refund.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
const releases = (orderId: string) => prisma.orderStatusEvent.count({ where: { orderId, status: 'RECEIVED' } });
const balance = async () => Number((await prisma.wallet.findUnique({ where: { userId: customerId } }))?.balance ?? 0);
const mails = (re: RegExp) => h.emails.mock.calls.filter(([m]) => re.test(`${m.subject}\n${m.body}`));
/** What Razorpay holds for these payments after refunds, in paise. */
const heldPaise = (...pays: Pay[]) =>
  pays.reduce((n, p) => n + (p.captured ? p.amount : 0) - rzp.refundsOf(p.id).filter((r) => r.status !== 'failed').reduce((m, r) => m + r.amount, 0), 0);
/** Make everything on the order old enough for the next job run. */
async function age(orderId: string) {
  await prisma.$executeRaw`UPDATE "Payment" SET "updatedAt" = now() - interval '2 days' WHERE "orderId" = ${orderId}`;
  await prisma.$executeRaw`UPDATE "Refund" SET "createdAt" = timezone('utc', now()) - interval '5 minutes', "providerData" = COALESCE("providerData", '{}'::jsonb) - 'checkedAt' WHERE "orderId" = ${orderId}`;
}
/** One Postgres write of one order fails, as if the process died there. Returns the repair. */
async function crashOn(table: string, op: 'INSERT' | 'UPDATE', when: string) {
  const name = `qa_${uid()}`;
  await prisma.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE ${op} ON "${table}" FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION qa_boom()`);
  return () => prisma.$executeRawUnsafe(`DROP TRIGGER ${name} ON "${table}"`);
}

/** Razorpay is used while both are connected, so a switch to PhonePe means Razorpay is disconnected. */
const switchToPhonePe = async (s: Shop) => {
  await connectPhonePe(s);
  await disconnectRazorpay(s);
};
const disconnectRazorpay = async (s: Shop) => {
  await prisma.integrationCredential.updateMany({ where: { restaurantId: s.id, provider: 'RAZORPAY' }, data: { status: 'DISCONNECTED' } });
  await invalidateTag(`integration:${s.id}:RAZORPAY`);
};
const connectPhonePe = async (s: Shop) => {
  await prisma.integrationCredential.create({ data: { restaurantId: s.id, provider: 'PHONEPE', status: 'CONNECTED', configEncrypted: encryptJSON({ clientId: 'c', clientSecret: uid(), env: 'SANDBOX' }), summary: {} } });
  await invalidateTag(`integration:${s.id}:PHONEPE`);
};

beforeAll(async () => {
  rzp = await startFakeRazorpay();
  await startFront(process.env.RAZORPAY_API_BASE!);
  await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION qa_boom() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'qa crash'; END $$ LANGUAGE plpgsql`);
  customerId = (await prisma.user.create({ data: { name: 'Asha', role: 'CUSTOMER', phone: `+9197${Date.now() % 1e8}`, email: `qc-${uid()}@test.invalid` } })).id;
  adminId = (await prisma.user.create({ data: { role: 'SUPER_ADMIN', email: `qs-${uid()}@test.invalid` } })).id;
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  frontServer.closeAllConnections();
  await new Promise((r) => frontServer.close(r));
  await rzp.close();
});
beforeEach(() => {
  vi.unstubAllEnvs();
  rzp.recover();
  rzp.allowCapture(true);
  rzp.refundsSettleAs('processed');
  Object.assign(front, { lateRefunds: 0, ignoreIdempotencyKey: false, refundError: null, onOrderAsk: null });
  front.down.clear();
  h.emails.mockClear();
  asCustomer();
});

// ── Money that must go back ─────────────────────────────────────────────────
describe('late and extra money, end to end', () => {
  it('R8: cancelled, then paid: every channel reports it, one full refund, never released', async () => {
    const s = await shop();
    const { orderId, paymentId, rzpOrder } = await opened(s);
    await transitionOrder(orderId, 'CANCELLED_BY_CUSTOMER');
    const pay = rzp.pay(rzpOrder);
    await Promise.all([
      send(s, 'payment.captured', { payment: pay }),
      send(s, 'order.paid', { payment: pay, order: { id: rzpOrder } }),
      verify(s, orderId, rzpOrder, pay.id),
      callback(orderId),
      job(),
    ]);
    await send(s, 'refund.processed', { payment: pay, refund: rzp.refundsOf(pay.id)[0] });
    await age(orderId);
    await job();
    await send(s, 'payment.captured', { payment: pay });
    expect(rzp.refundsOf(pay.id)).toMatchObject([{ amount: 30000, status: 'processed' }]);
    expect(await refunds(orderId)).toMatchObject([{ status: 'COMPLETED', destination: 'ORIGINAL_PAYMENT' }]);
    expect(await releases(orderId)).toBe(0);
    expect(await status(orderId)).toBe('REFUNDED');
    expect((await payments(orderId)).map((p) => p.status)).toEqual(['REFUNDED']);
    expect((await payNow(orderId)).status).toBe(409);
    expect((await refund(orderId, 300)).status).toBe(400);
    expect((await refund(orderId, 1, 'WALLET')).status).toBe(400);
    expect(heldPaise(pay)).toBe(0);
    expect(paymentId).toBeTruthy();
  });

  it('extra capture: two payments on one Razorpay order, events for both repeated: one kept, one returned', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const [a, b] = [rzp.pay(rzpOrder), rzp.pay(rzpOrder)];
    await Promise.all([a, b, a, b, b, a].map((p) => send(s, 'payment.captured', { payment: p })));
    await age(orderId);
    await job();
    expect(heldPaise(a, b)).toBe(30000);
    expect(rzp.refundsOf(a.id).length + rzp.refundsOf(b.id).length).toBe(1);
    expect(await releases(orderId)).toBe(1);
    expect(await status(orderId)).toBe('RECEIVED');
    // The returned payment does not eat into what the live order may still refund.
    await deliver(orderId);
    expect((await refund(orderId, 300)).body).toMatchObject({ ok: true, status: 'COMPLETED' });
    expect(heldPaise(a, b)).toBe(0);
    expect(await status(orderId)).toBe('REFUNDED');
  });

  it('automatic refund refused for low balance: alerted, visible, not looped; a Dashboard refund then closes it', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    await transitionOrder(orderId, 'CANCELLED_BY_CUSTOMER');
    const pay = rzp.pay(rzpOrder);
    front.refundError = 'Your account does not have enough balance to carry out the refund operation.';
    await send(s, 'payment.captured', { payment: pay });
    const posts = front.refundPosts.length;
    asAdmin();
    const before = await (await platformAttention(new Request('http://x/') as never)).json();
    expect(await refunds(orderId)).toMatchObject([{ status: 'FAILED' }]);
    expect(mails(/enough balance/).length).toBeGreaterThan(0);
    front.refundError = null;
    await age(orderId);
    await job();
    expect(front.refundPosts.length).toBe(posts); // R16 in R2: a failed refund is not retried by itself
    const r = { id: `rfnd_${uid()}`, entity: 'refund', amount: 30000, currency: 'INR', payment_id: pay.id, status: 'processed', notes: [], receipt: null, acquirer_data: { arn: 'A1' } };
    rzp.respond('GET /refunds/:id', r);
    await send(s, 'refund.processed', { payment: pay, refund: r });
    expect(await status(orderId)).toBe('REFUNDED');
    const after = await (await platformAttention(new Request('http://x/') as never)).json();
    expect(before.extraCaptures - after.extraCaptures).toBe(1);
    expect(before.failedRefunds - after.failedRefunds).toBe(1);
  });

  it('a wallet share is given back when an order is cancelled before its late payment', async () => {
    const s = await shop();
    const start = await fundWallet(500);
    const o = await walletOrder(s);
    expect(await balance()).toBe(start - 100);
    await transitionOrder(o.orderId, 'CANCELLED_BY_CUSTOMER');
    const pay = rzp.pay(o.rzpOrder);
    await send(s, 'payment.captured', { payment: pay });
    expect(heldPaise(pay)).toBe(0);
    expect(await balance()).toBe(start);
  });

  it('cancelled between capture and release: the Razorpay money and the wallet share both go back', async () => {
    const s = await shop();
    const start = await fundWallet(500);
    const o = await walletOrder(s);
    const repair = await crashOn('OrderStatusEvent', 'INSERT', `NEW."orderId" = '${o.orderId}' AND NEW."status" = 'RECEIVED'`);
    const pay = rzp.pay(o.rzpOrder);
    await send(s, 'payment.captured', { payment: pay });
    await repair();
    await transitionOrder(o.orderId, 'CANCELLED_BY_CUSTOMER');
    await age(o.orderId);
    await job();
    expect(heldPaise(pay)).toBe(0);
    expect(await releases(o.orderId)).toBe(0);
    // Either the share is back, or somebody is told it is owed.
    expect({ missing: start - (await balance()), told: mails(/wallet/i).length > 0 }).not.toEqual({ missing: 100, told: false });
  });
});

async function fundWallet(rupees: number) {
  await prisma.wallet.upsert({ where: { userId: customerId }, update: { balance: rupees }, create: { userId: customerId, balance: rupees } });
  return rupees;
}
/** ₹400 thali: ₹100 from the wallet, ₹300 through Razorpay, placed through the real route. */
async function walletOrder(s: Shop) {
  const { status: code, body } = await place(s, { walletApply: 100 });
  expect(code, JSON.stringify(body)).toBe(200);
  expect(body.payment).toMatchObject({ providerName: 'razorpay', amount: 300 });
  return { orderId: body.orderId as string, rzpOrder: body.payment.providerOrderId as string };
}
async function place(s: Shop, extra: Pay = {}) {
  asCustomer();
  const res = await ordersRoute(post({ branchId: s.branchId, items: [{ comboId: s.comboId, quantity: 1 }], paymentMethod: 'RAZORPAY', fulfillmentType: 'PICKUP', ...extra }));
  return { status: res.status, body: (await res.json()) as Pay };
}

// ── Crash between steps ─────────────────────────────────────────────────────
describe('a crash between any two steps is finished by the job, once', () => {
  it('R5: money recorded, order not released', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const repair = await crashOn('OrderStatusEvent', 'INSERT', `NEW."orderId" = '${orderId}' AND NEW."status" = 'RECEIVED'`);
    const pay = rzp.pay(rzpOrder);
    await send(s, 'payment.captured', { payment: pay });
    expect([await status(orderId), (await payments(orderId))[0]!.status]).toEqual(['PAYMENT_PENDING', 'CAPTURED']);
    expect((await (await statusRoute(new Request(`http://x/?orderId=${orderId}`) as never)).json()).state).toBe('PAID');
    await repair();
    await Promise.all([job(), job()]);
    expect([await status(orderId), await releases(orderId), heldPaise(pay)]).toEqual(['RECEIVED', 1, 30000]);
  });

  it('the capture itself could not be written: the stored event is retried', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const repair = await crashOn('Payment', 'UPDATE', `NEW."orderId" = '${orderId}' AND NEW."status" = 'CAPTURED'`);
    const id = `evt_${uid()}`;
    expect((await send(s, 'payment.captured', { payment: rzp.pay(rzpOrder) }, id)).status).toBe(200);
    const ev = await prisma.paymentWebhookEvent.findFirstOrThrow({ where: { providerEventId: { endsWith: id } } });
    expect(ev).toMatchObject({ processed: false, attempts: 1 });
    await repair();
    await prisma.paymentWebhookEvent.update({ where: { id: ev.id }, data: { nextAttemptAt: new Date(0) } });
    await job();
    expect([await status(orderId), await releases(orderId)]).toEqual(['RECEIVED', 1]);
  });

  it('died while holding the event: nobody else takes it until the lease ends, then it is finished', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const pay = rzp.pay(rzpOrder);
    const ev = await prisma.paymentWebhookEvent.create({
      data: { provider: 'razorpay', eventType: 'payment.captured', providerEventId: `rzp:${s.id}:evt_${uid()}`, restaurantId: s.id, attempts: 1, leaseOwner: 'dead', leaseExpiresAt: new Date(Date.now() + 60_000), rawPayload: { event: 'payment.captured', payload: { payment: { entity: { id: pay.id, order_id: rzpOrder } } } } },
    });
    await job();
    expect((await prisma.paymentWebhookEvent.findUniqueOrThrow({ where: { id: ev.id } })).processed).toBe(false);
    await prisma.paymentWebhookEvent.update({ where: { id: ev.id }, data: { leaseExpiresAt: new Date(0) } });
    await job();
    expect((await prisma.paymentWebhookEvent.findUniqueOrThrow({ where: { id: ev.id } })).processed).toBe(true);
    expect(await status(orderId)).toBe('RECEIVED');
  });

  it('late money recorded, refund row not written', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    await transitionOrder(orderId, 'CANCELLED_BY_CUSTOMER');
    const repair = await crashOn('Refund', 'INSERT', `NEW."orderId" = '${orderId}'`);
    const pay = rzp.pay(rzpOrder);
    await send(s, 'payment.captured', { payment: pay });
    expect([await refunds(orderId), rzp.refundsOf(pay.id)]).toEqual([[], []]);
    await repair();
    await Promise.all([job(), job()]);
    expect(rzp.refundsOf(pay.id)).toHaveLength(1);
    expect(await status(orderId)).toBe('REFUNDED');
  });

  it('Razorpay made the refund, our answer was not written', async () => {
    const s = await shop();
    const { orderId, pay } = await paid(s);
    await deliver(orderId);
    const repair = await crashOn('Refund', 'UPDATE', `NEW."orderId" = '${orderId}' AND NEW."status" = 'COMPLETED'`);
    await refund(orderId, 300).catch(() => {});
    expect(await refunds(orderId)).toMatchObject([{ status: 'PENDING', providerRef: null }]);
    expect(rzp.refundsOf(pay.id)).toHaveLength(1);
    await repair();
    await age(orderId);
    await job();
    expect(rzp.refundsOf(pay.id)).toHaveLength(1);
    expect([(await refunds(orderId))[0]!.status, await status(orderId)]).toEqual(['COMPLETED', 'REFUNDED']);
  });

  it('refund complete, order not moved on', async () => {
    const s = await shop();
    const { orderId, pay } = await paid(s);
    await deliver(orderId);
    const repair = await crashOn('Order', 'UPDATE', `NEW."id" = '${orderId}' AND NEW."status" = 'REFUNDED'`);
    await refund(orderId, 300);
    expect(await status(orderId)).not.toBe('REFUNDED');
    await repair();
    await job();
    expect([await status(orderId), heldPaise(pay)]).toEqual(['REFUNDED', 0]);
  });
});

// ── Everything at once ──────────────────────────────────────────────────────
describe('races', () => {
  /** Repeatable randomness: the seed is in the test name. */
  const rng = (a: number) => () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it.each(Array.from({ length: 10 }, (_, i) => [i, ['plain', 'gateway errors', 'cancelled meanwhile', 'paid twice', 'manual capture'][i % 5]!] as const))(
    'R1 R13 round %i (%s): verify, webhook, callback, status, job and retry together, then the books balance',
    async (seed, kind) => {
      const rand = rng(seed + 1);
      const s = await shop();
      const { orderId, rzpOrder } = await opened(s);
      const failed = rzp.pay(rzpOrder, { status: 'failed' });
      const pays = [rzp.pay(rzpOrder, kind === 'manual capture' ? { status: 'authorized' } : {})];
      if (kind === 'paid twice') pays.push(rzp.pay(rzpOrder));
      const snapshots = pays.map((p) => ({ ...p })); // an event carries the state of when it was made
      if (kind === 'gateway errors') rzp.fail('GET /orders/:id/payments', '500', 4);
      const any = () => Math.floor(rand() * pays.length);
      const ops: (() => Promise<unknown>)[] = [
        () => send(s, 'payment.failed', { payment: failed }),
        () => send(s, 'payment.authorized', { payment: { ...snapshots[any()], status: 'authorized' } }),
        () => send(s, 'payment.captured', { payment: snapshots[any()]! }, `evt_same_${orderId}`),
        () => send(s, 'payment.captured', { payment: snapshots[any()]! }, `evt_same_${orderId}`),
        () => send(s, 'order.paid', { payment: snapshots[any()]!, order: { id: rzpOrder } }),
        () => verify(s, orderId, rzpOrder, pays[any()]!.id),
        () => verify(s, orderId, rzpOrder, pays[any()]!.id),
        () => callback(orderId),
        () => statusRoute(new Request(`http://x/?orderId=${orderId}`) as never),
        () => job(),
        () => payRoute(post(), ctx({ id: orderId })),
        () => payRoute(post(), ctx({ id: orderId })),
        ...(kind === 'cancelled meanwhile' ? [() => transitionOrder(orderId, 'CANCELLED_BY_CUSTOMER').catch(() => {})] : []),
      ];
      const shuffled = ops.map((op) => [rand(), op] as const).sort((x, y) => x[0] - y[0]);
      const replies = await Promise.all(shuffled.map(async ([wait, op]) => (await new Promise((r) => setTimeout(r, wait * 60)), op())));
      expect(replies.filter((r): r is Response => r instanceof Response && r.status >= 500)).toEqual([]);

      rzp.recover();
      for (let i = 0; i < 2; i++) {
        await age(orderId);
        await job();
      }
      // The whole story again, backwards.
      for (const p of [...snapshots].reverse()) await send(s, 'payment.captured', { payment: p });
      await send(s, 'payment.failed', { payment: failed });

      const rows = await payments(orderId);
      const released = await releases(orderId);
      expect(new Set(rows.map((r) => r.providerRef)).size, 'one Razorpay order').toBe(1);
      expect(released).toBeLessThanOrEqual(1);
      if (kind !== 'cancelled meanwhile') expect([released, await status(orderId)]).toEqual([1, 'RECEIVED']);
      expect(heldPaise(...pays), 'money kept').toBe(released ? 30000 : 0);
      expect(rows.filter((r) => r.status === 'CAPTURED')).toHaveLength(released);
      expect(rows.filter((r) => r.status === 'REFUNDED')).toHaveLength(pays.length - released);
      for (const p of pays) expect(rzp.refundsOf(p.id).length).toBeLessThanOrEqual(1);
    },
  );

  it.each([false, true])('R9: refund reply lost, then operator retry, recheck and job together: one refund (idempotency key ignored: %s)', async (ignored) => {
    front.ignoreIdempotencyKey = ignored;
    const s = await shop();
    const { orderId, pay } = await paid(s);
    await deliver(orderId);
    front.lateRefunds = 1; // Razorpay starts on it only after we have given up
    const first = await refund(orderId, 300);
    expect(first.body).toMatchObject({ ok: true, status: 'PENDING' });
    expect(rzp.refundsOf(pay.id)).toHaveLength(0);
    await age(orderId);
    asAdmin();
    const recheck = () => recheckRefund(post(), ctx({ id: first.body.refundId }));
    const again = await Promise.all([refund(orderId, 300), recheck(), job(), recheck(), refund(orderId, 300)]);
    for (const r of [again[0], again[4]]) expect(r.status, JSON.stringify(r.body)).toBeGreaterThanOrEqual(400);
    await new Promise((r) => setTimeout(r, 1500));
    await age(orderId);
    await job();
    expect(rzp.refundsOf(pay.id)).toMatchObject([{ amount: 30000 }]);
    expect(await refunds(orderId)).toMatchObject([{ status: 'COMPLETED', id: first.body.refundId }]);
    const sent = front.refundPosts.filter((p) => p.path.includes(pay.id));
    expect(new Set(sent.map((p) => `${p.key}${JSON.stringify(p.body)}`)).size, 'same key, same body').toBe(1);
  });

  it('R10: ten parallel refunds through the route: wallet and gateway together never exceed the order', async () => {
    const s = await shop();
    const start = await fundWallet(0);
    const { orderId, pay } = await paid(s);
    await deliver(orderId);
    await Promise.all(Array.from({ length: 10 }, (_, i) => refund(orderId, 100, i % 2 ? 'WALLET' : 'ORIGINAL_PAYMENT').catch(() => {})));
    const back = 30000 - heldPaise(pay) + ((await balance()) - start) * 100;
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThanOrEqual(30000);
    expect((await refunds(orderId)).filter((r) => r.status !== 'FAILED').reduce((n, r) => n + Number(r.amount), 0) * 100).toBe(back);
  });

  it('R11: accepted, then reported failed by webhook: cap freed, alert sent, a new refund pays once', async () => {
    const s = await shop();
    const { orderId, pay } = await paid(s);
    await deliver(orderId);
    rzp.refundsSettleAs('pending');
    expect((await refund(orderId, 300)).body.status).toBe('PENDING');
    expect((await refund(orderId, 300)).status).toBeGreaterThanOrEqual(400);
    const [r] = rzp.refundsOf(pay.id);
    Object.assign(r!, { status: 'failed' });
    Object.assign(pay, { status: 'captured', amount_refunded: 0 });
    rzp.respond('GET /refunds/:id', r);
    await send(s, 'refund.failed', { payment: pay, refund: r! });
    expect(mails(/refund failed/i).length).toBeGreaterThan(0);
    rzp.refundsSettleAs('processed');
    expect((await refund(orderId, 300)).body).toMatchObject({ ok: true, status: 'COMPLETED' });
    expect([heldPaise(pay), await status(orderId)]).toEqual([0, 'REFUNDED']);
  });
});

// ── Accounts ────────────────────────────────────────────────────────────────
describe('accounts', () => {
  it('R12: an order on my own account that names your payment in its notes changes nothing of yours', async () => {
    const [mine, yours] = [await shop(), await shop()];
    const { orderId, paymentId } = await opened(yours);
    await prisma.payment.update({ where: { id: paymentId }, data: { providerRef: null } }); // the worst moment: your reply was lost
    const before = await payments(orderId);
    const { razorpayRequest } = await import('@/server/payments/razorpay-api');
    const bait = await razorpayRequest<{ id: string }>({ keyId: mine.keyId, keySecret: mine.secret }, 'POST', '/orders', { body: { amount: 30000, currency: 'INR', receipt: uid(), notes: { orderId, paymentId } } });
    const pay = rzp.pay(bait.id);
    await send(mine, 'payment.captured', { payment: pay });
    await send(mine, 'payment.dispute.created', { payment: pay, dispute: { id: `disp_${uid()}`, payment_id: pay.id, amount: 1, currency: 'INR', status: 'open', phase: 'chargeback', created_at: 1 } });
    expect(await payments(orderId)).toEqual(before);
    expect(await status(orderId)).toBe('PAYMENT_PENDING');
  });

  it('R20: forged, misdirected and malformed webhooks: never a crash, never a change', async () => {
    const [s, other] = [await shop(), await shop()];
    const { orderId, rzpOrder } = await opened(s);
    const pay = rzp.pay(rzpOrder);
    const good = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: pay } } });
    const before = [await payments(orderId), await prisma.paymentWebhookEvent.count()];
    const bad: [string, Response][] = [
      ['no signature', await webhookRoute(new Request('http://x', { method: 'POST', body: good }), ctx({ credentialId: s.id }))],
      ['empty signature', await sendRaw(s.id, good, s.hook, { 'x-razorpay-signature': '' })],
      ['wrong secret', await sendRaw(s.id, good, 'guess')],
      ['the API secret', await sendRaw(s.id, good, s.secret)],
      ['another restaurant', await sendRaw(s.id, good, other.hook)],
      ['unknown account', await sendRaw('nobody', good, s.hook)],
      ['platform, not configured', await sendRaw('platform', good, s.hook)],
      ['empty secret', await sendRaw(s.id, good, '')],
      ['too large', await sendRaw(s.id, good + ' '.repeat(300_000), s.hook)],
      ['body changed after signing', await sendRaw(s.id, good.replace('30000', '30001'), s.hook, { 'x-razorpay-signature': crypto.createHmac('sha256', s.hook).update(good).digest('hex') })],
      ['old platform URL', await oldWebhookRoute(new Request('http://x', { method: 'POST', body: good, headers: { 'x-razorpay-signature': crypto.createHmac('sha256', s.hook).update(good).digest('hex') } }))],
    ];
    expect(bad.map(([name, r]) => `${name}: ${r.status}`)).toEqual(bad.map(([name]) => `${name}: 400`));
    expect([await payments(orderId), await prisma.paymentWebhookEvent.count()]).toEqual(before);
    // Signed by the real secret, but nonsense.
    for (const body of ['', 'null', '[]', '{', '{"event":1}', '{"event":"payment.captured"}', '{"event":"payment.captured","payload":{"payment":{"entity":{"id":7,"order_id":["x"]}}}}', '{"event":"refund.processed","payload":{"refund":{"entity":{}}}}', '{"event":"payment.dispute.created","payload":{}}']) {
      expect((await sendRaw(s.id, body, s.hook)).status, body).toBe(200);
    }
    expect(await payments(orderId)).toEqual(before[0]);
  });

  it('an event with plain values next to its entities is stored (refund.speed_changed, R2 1.4)', async () => {
    const s = await shop();
    const { pay } = await paid(s);
    const body = JSON.stringify({
      entity: 'event', event: 'refund.speed_changed', contains: ['refund', 'payment'],
      payload: { refund: { entity: { id: 'rfnd_x', payment_id: pay.id, amount: 200, currency: 'INR', status: 'processed', notes: [], receipt: null } }, payment: { entity: pay }, created_at: 1586439890 },
    });
    const id = `evt_${uid()}`;
    expect((await sendRaw(s.id, body, s.hook, { 'x-razorpay-event-id': id })).status).toBe(200);
    expect(await prisma.paymentWebhookEvent.count({ where: { providerEventId: { endsWith: id } } })).toBe(1);
  });

  it('one restaurant’s account hangs: another’s webhook and job still work', async () => {
    const [bad, good] = [await shop(), await shop()];
    const stuck = [];
    for (let i = 0; i < 4; i++) stuck.push(await opened(bad));
    const viaHook = await opened(good);
    const viaJob = await opened(good);
    rzp.pay(viaJob.rzpOrder);
    for (const o of [viaJob, ...stuck]) await age(o.orderId);
    front.down.set(bad.keyId, 'hang');
    await send(good, 'payment.captured', { payment: rzp.pay(viaHook.rzpOrder) });
    expect(await status(viaHook.orderId)).toBe('RECEIVED');
    await job();
    if ((await status(viaJob.orderId)) !== 'RECEIVED') await job();
    expect(await status(viaJob.orderId)).toBe('RECEIVED');
    for (const o of stuck) expect(await status(o.orderId)).toBe('PAYMENT_PENDING');
  }, 240_000);

  it('R7: account down: the unpaid job route leaves its orders alone and still closes the others', async () => {
    const [bad, good] = [await shop(), await shop()];
    const [waiting, unpaid] = [await opened(bad), await opened(good)];
    const pay = rzp.pay(waiting.rzpOrder);
    for (const o of [waiting, unpaid]) {
      const past = new Date(Date.now() - 2 * 3_600_000);
      await prisma.order.update({ where: { id: o.orderId }, data: { createdAt: past } });
      await prisma.payment.updateMany({ where: { orderId: o.orderId }, data: { createdAt: past } });
    }
    front.down.set(bad.keyId, 'drop');
    expect((await unpaidJob(post({}, { 'x-internal-secret': 'qa-cron' }))).status).toBe(200);
    expect([await status(waiting.orderId), await status(unpaid.orderId)]).toEqual(['PAYMENT_PENDING', 'PAYMENT_FAILED']);
    front.down.clear();
    await unpaidJob(post({}, { 'x-internal-secret': 'qa-cron' }));
    expect([await status(waiting.orderId), heldPaise(pay)]).toEqual(['RECEIVED', 30000]);
  });

  it('the unpaid job never cancels an order paid while it was still asking about another attempt', async () => {
    const s = await shop();
    const { orderId, paymentId, rzpOrder } = await opened(s);
    const { razorpayRequest } = await import('@/server/payments/razorpay-api');
    const b = await razorpayRequest<{ id: string }>({ keyId: s.keyId, keySecret: s.secret }, 'POST', '/orders', { body: { amount: 30000, currency: 'INR', receipt: uid(), notes: {} } });
    const past = new Date(Date.now() - 3 * 86_400_000);
    const first = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    await prisma.payment.create({ data: { orderId, method: 'RAZORPAY', amount: first.amount, providerName: 'razorpay', providerRef: b.id, credentialOwnerId: first.credentialOwnerId } });
    await prisma.order.update({ where: { id: orderId }, data: { createdAt: past, status: 'PAYMENT_FAILED' } });
    await prisma.payment.updateMany({ where: { orderId }, data: { createdAt: past } });
    let answered = '';
    let pay: Pay | undefined;
    front.onOrderAsk = async (id) => {
      if (id !== rzpOrder && id !== b.id) return;
      if (!answered || answered === id) return void (answered = id);
      front.onOrderAsk = null;
      pay = rzp.pay(answered);
      await send(s, 'payment.captured', { payment: pay });
    };
    await unpaidJob(post({}, { 'x-internal-secret': 'qa-cron' }));
    expect(await releases(orderId), 'the kitchen got it').toBe(1);
    expect({ status: await status(orderId), heldPaise: heldPaise(pay!) }).toEqual({ status: 'RECEIVED', heldPaise: 30000 });
  });

  it('R15: keys disconnected while a refund is unanswered: the job still finishes it on the same account', async () => {
    const s = await shop();
    const { orderId, pay } = await paid(s);
    await deliver(orderId);
    rzp.fail('POST /payments/:id/refund', 'accept-then-drop');
    expect((await refund(orderId, 300)).body.status).toBe('PENDING');
    await disconnect(s.id, 'RAZORPAY');
    await age(orderId);
    await job();
    expect(rzp.refundsOf(pay.id)).toHaveLength(1);
    expect(await status(orderId)).toBe('REFUNDED');
  });

  it('R15: PhonePe connected after the Razorpay checkout opened: capture and refund still go to Razorpay', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    await connectPhonePe(s);
    const pay = rzp.pay(rzpOrder);
    expect((await verify(s, orderId, rzpOrder, pay.id)).status).toBe(200);
    await deliver(orderId);
    expect((await refund(orderId, 300)).body.status).toBe('COMPLETED');
    expect(heldPaise(pay)).toBe(0);
  });

  it('paid on Razorpay, not heard yet, gateway switched to PhonePe: Pay now refuses instead of opening a second page', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    rzp.pay(rzpOrder);
    await connectPhonePe(s);
    const again = await payNow(orderId);
    expect(again.body.payment?.providerName, 'a second gateway page was opened for a paid order').not.toBe('phonepe');
    expect(again.status).toBe(409);
  });
});

// ── Pay at the door ─────────────────────────────────────────────────────────
describe('payment link at the door', () => {
  async function door() {
    const s = await shop();
    const order = await newOrder(s, { method: 'COD', status: 'OUT_FOR_DELIVERY' });
    const user = await prisma.user.create({ data: { role: 'RIDER', email: `qr-${uid()}@test.invalid` } });
    const rider = await prisma.riderProfile.create({ data: { userId: user.id } as never });
    const a = await prisma.riderAssignment.create({ data: { orderId: order.id, riderId: rider.id } as never });
    await prisma.codCollection.create({ data: { orderId: order.id, riderId: rider.id, amountToCollect: 300 } as never });
    h.session = { user: { id: user.id, role: 'RIDER' } };
    const link = (await (await doorPay(post(), ctx({ id: a.id }))).json()).payment.providerOrderId as string;
    const cod = () => prisma.codCollection.findUniqueOrThrow({ where: { orderId: order.id } });
    return { s, orderId: order.id, link, cod };
  }

  it('cash recorded in the same moment as a link payment stays recorded, and operators are told', async () => {
    const d = await door();
    const pay = rzp.payLink(d.link);
    let hook!: Promise<Response>;
    await prisma.$transaction(
      async (tx) => {
        await markCodCollectedOnDelivery(tx, d.orderId); // the rider delivered and took ₹300
        hook = send(d.s, 'payment_link.paid', { payment_link: { id: d.link, status: 'paid' }, payment: pay });
        // Wait until the webhook is blocked behind this transaction, or done without it.
        for (let i = 0; i < 100; i++) {
          const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%CodCollection%'`;
          if (n) break;
          await new Promise((r) => setTimeout(r, 50));
        }
      },
      { timeout: 30_000 },
    );
    await hook;
    expect((await payments(d.orderId))[0]!.status).toBe('CAPTURED');
    expect(Number((await d.cod()).amountCollected), 'cash the rider is holding').toBe(300);
    expect(mails(/cash order was also paid/).length).toBeGreaterThan(0);
  });

  it('a door link opened before the key was replaced (same account) is still settled', async () => {
    const d = await door();
    const pay = rzp.payLink(d.link);
    rzp.addKey(`${d.s.keyId}n`, 'new', d.s.keyId);
    rzp.revokeKey(d.s.keyId);
    await saveRazorpayKeys(d.s.id, { keyId: `${d.s.keyId}n`, keySecret: 'new', webhookSecret: 'w-new' }, {});
    front.keysUsed.length = 0;
    expect((await send(d.s, 'payment_link.paid', { payment_link: { id: d.link, status: 'paid' }, payment: pay })).status).toBe(200);
    expect(front.keysUsed, 'the working key was tried').toContain(`${d.s.keyId}n`);
    expect((await payments(d.orderId))[0]!.status).toBe('CAPTURED');
    expect((await d.cod()).status).toBe('COLLECTED');
  });

  it('the rider screen says paid when an earlier link was paid, whatever the newest link says', async () => {
    const d = await door();
    const [p1] = await payments(d.orderId);
    await prisma.payment.update({ where: { id: p1!.id }, data: { providerData: { shortUrl: 'https://x', expireAt: Date.now() - 1000 } } });
    const a = await prisma.riderAssignment.findFirstOrThrow({ where: { orderId: d.orderId } });
    const second = (await (await doorPay(post(), ctx({ id: a.id }))).json()).payment.paymentId as string;
    await send(d.s, 'payment_link.paid', { payment_link: { id: d.link, status: 'paid' }, payment: rzp.payLink(d.link) });
    expect(await d.cod()).toMatchObject({ status: 'COLLECTED' });
    await prisma.payment.update({ where: { id: second }, data: { providerData: { shortUrl: 'https://x', expireAt: Date.now() - 1000 } } });
    const screen = await (await doorStatus(new Request('http://x/') as never, ctx({ id: a.id }))).json();
    expect(screen).toMatchObject({ state: 'COMPLETED' });
  });

  it('two links paid for one cash order: one closes the cash record, the other is returned', async () => {
    const d = await door();
    const [p1] = await payments(d.orderId);
    await prisma.payment.update({ where: { id: p1!.id }, data: { providerData: { shortUrl: 'https://x', expireAt: Date.now() - 1000 } } });
    const a = await prisma.riderAssignment.findFirstOrThrow({ where: { orderId: d.orderId } });
    const second = (await (await doorPay(post(), ctx({ id: a.id }))).json()).payment.providerOrderId as string;
    expect(second).not.toBe(d.link);
    const pays = [rzp.payLink(d.link), rzp.payLink(second)];
    await Promise.all([d.link, second].map((id, i) => send(d.s, 'payment_link.paid', { payment_link: { id, status: 'paid' }, payment: pays[i]! })));
    await age(d.orderId);
    await job();
    expect(heldPaise(...pays)).toBe(30000);
    expect(await d.cod()).toMatchObject({ status: 'COLLECTED' });
    expect(await status(d.orderId)).toBe('OUT_FOR_DELIVERY');
  });
});

// ── Amounts ─────────────────────────────────────────────────────────────────
describe('amounts', () => {
  it('a wallet plus Razorpay order refunded in parts: each side gets back exactly what it gave', async () => {
    const s = await shop();
    const start = await fundWallet(500);
    const o = await walletOrder(s);
    const pay = rzp.pay(o.rzpOrder);
    await send(s, 'payment.captured', { payment: pay });
    await deliver(o.orderId);
    expect((await refund(o.orderId, 300.01)).status).toBe(400);
    expect((await refund(o.orderId, 120.55)).body.status).toBe('COMPLETED');
    expect((await refund(o.orderId, 40, 'WALLET')).body.status).toBe('COMPLETED');
    expect((await refund(o.orderId, 200)).status).toBe(400); // more than Razorpay still holds
    expect((await refund(o.orderId, 179.45)).body.status).toBe('COMPLETED');
    expect(await status(o.orderId)).toBe('DELIVERED');
    expect((await refund(o.orderId, 60.01, 'WALLET')).status).toBe(400);
    expect((await refund(o.orderId, 60, 'WALLET')).body.status).toBe('COMPLETED');
    expect([heldPaise(pay), await balance(), await status(o.orderId)]).toEqual([0, start, 'REFUNDED']);
    expect((await refund(o.orderId, 0.01, 'WALLET')).status).toBeGreaterThanOrEqual(400);
  });

  it.each([
    ['1.00', [1]],
    ['1.01', [1.01]],
    ['19.99', [9.99, 10]],
    ['33.33', [11.11, 11.11, 11.11]],
    ['299.99', [100.01, 99.99, 99.99]],
    ['1234.56', [0.1 + 0.2 + 1, 1000.07, 233.19]],
    ['4999.95', [1666.65, 1666.65, 1666.65]],
    ['100000.07', [33333.35, 33333.36, 33333.36]],
  ])('paise: ₹%s is charged and refunded to the paisa', async (total, parts) => {
    const s = await shop();
    const { orderId, pay } = await paid(s, total);
    expect(pay.amount).toBe(Number(total.replace('.', '')));
    await deliver(orderId);
    for (const p of parts) expect((await refund(orderId, p)).body, `${p}`).toMatchObject({ ok: true, status: 'COMPLETED' });
    expect(heldPaise(pay)).toBe(0);
    expect(await status(orderId)).toBe('REFUNDED');
    const atGateway = rzp.refundsOf(pay.id).map((r) => r.amount).sort();
    expect((await refunds(orderId)).map((r) => Math.round(Number(r.amount) * 100)).sort()).toEqual(atGateway);
  });

  it('a remainder under one rupee is refused at Razorpay with a reason and can go to the wallet', async () => {
    const s = await shop();
    const { orderId } = await paid(s, '100.50');
    await deliver(orderId);
    await refund(orderId, 100);
    expect(await refund(orderId, 0.5)).toMatchObject({ status: 400, body: { message: expect.stringMatching(/at least ₹1/) } });
    expect((await refund(orderId, 0.5, 'WALLET')).body.status).toBe('COMPLETED');
    expect(await status(orderId)).toBe('REFUNDED');
  });
});

// ── Operator routes ─────────────────────────────────────────────────────────
describe('operator routes', () => {
  it('payment recheck: super admin only, 404 for others’ gateways, honest while Razorpay is down, then settles', async () => {
    const s = await shop();
    const { orderId, paymentId, rzpOrder } = await opened(s);
    const pay = rzp.pay(rzpOrder);
    const call = async (id: string) => {
      const r = await recheckPayment(post(), ctx({ id }));
      return [r.status, r.status === 200 ? (await r.json()).state : null];
    };
    h.session = null;
    expect(await call(paymentId)).toEqual([401, null]);
    h.session = { user: { id: customerId, role: 'ADMIN' } };
    expect(await call(paymentId)).toEqual([403, null]);
    expect(await status(orderId)).toBe('PAYMENT_PENDING');
    asAdmin();
    const phonepe = await prisma.payment.create({ data: { orderId: (await newOrder(s)).id, method: 'PHONEPE', amount: 1, providerName: 'phonepe' } });
    expect(await call(phonepe.id)).toEqual([404, null]);
    expect(await call('nope')).toEqual([404, null]);
    front.down.set(s.keyId, 'drop');
    expect(await call(paymentId)).toEqual([200, 'UNKNOWN']);
    expect((await payments(orderId))[0]).toMatchObject({ status: 'PENDING', gatewayPaymentId: null });
    front.down.clear();
    expect(await call(paymentId)).toEqual([200, 'CAPTURED']);
    expect(await call(paymentId)).toEqual([200, 'CAPTURED']);
    expect([await status(orderId), await releases(orderId), heldPaise(pay)]).toEqual(['RECEIVED', 1, 30000]);
    expect(await prisma.auditLog.count({ where: { action: 'razorpay.payment.recheck', entityId: paymentId } })).toBe(3);
  });

  it('refund recheck: a wallet refund is 404, a refused one stays FAILED and is not sent again', async () => {
    const s = await shop();
    const { orderId, pay } = await paid(s);
    await deliver(orderId);
    const wallet = (await refund(orderId, 50, 'WALLET')).body.refundId;
    expect((await recheckRefund(post(), ctx({ id: wallet }))).status).toBe(404);
    expect((await recheckRefund(post(), ctx({ id: 'nope' }))).status).toBe(404);
    front.refundError = 'Your account does not have enough balance to carry out the refund operation.';
    expect((await refund(orderId, 100)).status).toBe(502);
    front.refundError = null;
    const failed = (await refunds(orderId)).find((r) => r.status === 'FAILED')!;
    await age(orderId);
    expect(await (await recheckRefund(post(), ctx({ id: failed.id }))).json()).toEqual({ status: 'FAILED' });
    expect(rzp.refundsOf(pay.id)).toHaveLength(0);
  });

  it('R18: settlement export: platform money is paid out, own-key orders owe commission, unknown money is held, and the sheet adds up', async () => {
    const s = await shop({ connect: false });
    vi.stubEnv('PAYMENT_PROVIDER', 'razorpay');
    vi.stubEnv('RAZORPAY_KEY_ID', s.keyId);
    vi.stubEnv('RAZORPAY_KEY_SECRET', s.secret);
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', s.hook);
    const viaPlatform = await opened(s);
    const lostOwner = await opened(s);
    const platform = { id: 'platform', hook: s.hook };
    for (const o of [viaPlatform, lostOwner]) await send(platform, 'payment.captured', { payment: rzp.pay(o.rzpOrder) });
    // The restaurant connects its own account; earlier orders must keep their collector.
    const own = { ...s, keyId: `${s.keyId}own`, secret: 'own', hook: 'w-own' };
    rzp.addKey(own.keyId, own.secret);
    await connect(own);
    const viaOwn = await paid(own);
    for (const o of [viaPlatform, lostOwner, viaOwn]) await deliver(o.orderId);
    await prisma.payment.update({ where: { id: lostOwner.paymentId }, data: { credentialOwnerId: null } });

    const url = `http://x/?restaurantId=${s.id}`;
    h.session = { user: { id: customerId, role: 'ADMIN' } };
    expect((await exportRoute(new Request(url) as never)).status).toBe(403);
    asAdmin();
    expect((await exportRoute(new Request('http://x/') as never)).status).toBe(400);
    const res = await exportRoute(new Request(url) as never);
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await res.arrayBuffer()) as never);
    const sheet = wb.getWorksheet('Order Level')!;
    const heads = (sheet.getRow(1).values as string[]).slice(1);
    const rows = Array.from({ length: sheet.rowCount - 1 }, (_, i) => Object.fromEntries(heads.map((name, c) => [name, sheet.getRow(i + 2).getCell(c + 1).value]))) as Record<string, any>[];
    expect(rows).toHaveLength(3);
    const line = async (orderId: string) => {
      const { code } = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
      return rows.find((r) => r['Order ID'] === code)!;
    };
    // ₹300: 30 commission, 6 gateway fee, 1.08 + 5.40 GST, 0.30 TDS
    expect(await line(viaPlatform.orderId)).toMatchObject({ 'Payment fee': 6, 'GST on fee': 6.48, 'Settlement (E)': 257.22, 'Settlement mode': 'PLATFORM_COLLECTED' });
    expect(await line(viaOwn.orderId)).toMatchObject({ 'Payment fee': 0, 'Settlement (E)': -35.7, 'Collected by restaurant (F)': 300, 'Settlement mode': 'DIRECT_TO_MERCHANT' });
    expect(await line(lostOwner.orderId)).toMatchObject({ 'Settlement (E)': 0, 'Held back (H)': 257.22, 'Needs check': 'YES' });
    for (const r of rows) {
      const e = r['Net order value (A)'] - r['Net deductions (C)'] + r['Paid by Flavrly (D)'] - r['Collected by restaurant (F)'] - r['Held back (H)'];
      expect(e).toBeCloseTo(r['Settlement (E)'], 2);
    }
    const summary: Record<string, any> = {};
    wb.getWorksheet('Summary')!.eachRow((r) => void (summary[String(r.getCell(1).value)] = r.getCell(2).value));
    expect(summary).toMatchObject({ 'Net settlement (negative: restaurant owes Flavrly)': 221.52, 'Held back': 257.22, 'Orders to check (collecting account not recorded)': 1, 'Orders the restaurant collected': 1 });
  });
});

// ── Placing the order ───────────────────────────────────────────────────────
describe('placing the order', () => {
  it('the reply to POST /api/orders is lost and the customer presses again: one order, paid once', async () => {
    const s = await shop();
    const clientRequestId = uid(); // the checkout form sends the same id for the same attempt
    const lost = await place(s, { clientRequestId }); // committed, but the phone never saw this answer
    const again = await place(s, { clientRequestId });
    expect([lost.status, again.status]).toEqual([200, 200]);
    const mine = await prisma.order.findMany({ where: { branchId: s.branchId } });
    const pays = [lost, again].map((r) => rzp.pay(r.body.payment.providerOrderId));
    for (const p of pays) await send(s, 'payment.captured', { payment: p });
    const cooking = await prisma.order.count({ where: { branchId: s.branchId, status: 'RECEIVED' } });
    expect({ orders: mine.length, cooking, heldPaise: heldPaise(...pays) }).toEqual({ orders: 1, cooking: 1, heldPaise: 40000 });
  });

  it('order id: two posts at once make one order; a changed cart, or no id, makes a new one', async () => {
    const s = await shop();
    const clientRequestId = uid();
    const both = await Promise.all([place(s, { clientRequestId }), place(s, { clientRequestId })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(both[0]!.body.orderId).toBe(both[1]!.body.orderId);
    expect(both[0]!.body.payment.providerOrderId).toBe(both[1]!.body.payment.providerOrderId);
    const changed = await place(s, { clientRequestId, items: [{ comboId: s.comboId, quantity: 2 }] });
    expect(changed.body.payment.amount).toBe(800);
    await place(s);
    await place(s);
    expect(await prisma.order.count({ where: { branchId: s.branchId } })).toBe(4);
    expect((await place(s, { clientRequestId: 'no spaces allowed' })).status).toBe(400);
  });

  it('order id: a repeat of a paid or cash order returns it with nothing to pay, and spends the wallet once', async () => {
    const s = await shop();
    const start = await fundWallet(500);
    const online = { clientRequestId: uid(), walletApply: 100 };
    const first = await place(s, online);
    rzp.pay(first.body.payment.providerOrderId); // paid, but nobody told us
    const again = await place(s, online);
    expect(again).toMatchObject({ status: 200, body: { orderId: first.body.orderId, payment: null } });
    expect(again.body.paymentError).toBeUndefined();
    expect([await status(first.body.orderId), await balance()]).toEqual(['RECEIVED', start - 100]);
    const cash = { clientRequestId: uid(), paymentMethod: 'COD', fulfillmentType: 'DELIVERY', addressId: await mappedAddress(customerId) };
    const [a, b] = [await place(s, cash), await place(s, cash)];
    expect(b.body).toMatchObject({ orderId: a.body.orderId, payment: null });
  });
});

describe('payments list', () => {
  it('a payment the customer gave up on is Failed, not Waiting, in the row and in both filters', async () => {
    const s = await shop();
    const ids: Record<string, string> = {};
    for (const orderStatus of ['PAYMENT_PENDING', 'PAYMENT_FAILED', 'CANCELLED_BY_ADMIN']) {
      const o = await newOrder(s, { status: orderStatus });
      ids[orderStatus] = (await prisma.payment.create({ data: { orderId: o.id, method: 'RAZORPAY', status: 'PENDING', amount: 300, providerName: 'razorpay', providerRef: `order_${uid()}` } })).id;
    }
    const list = async (q = '') => ((await (await razorpayListResponse('payments', s.id, new URLSearchParams(q))).json()).rows as Pay[]).map((r) => [r.id, r.status]);
    const waiting = [ids.PAYMENT_PENDING, 'PENDING'];
    const failed = [[ids.PAYMENT_FAILED, 'FAILED'], [ids.CANCELLED_BY_ADMIN, 'FAILED']];
    expect((await list()).sort()).toEqual([waiting, ...failed].sort());
    expect(await list('status=PENDING')).toEqual([waiting]);
    expect((await list('status=FAILED')).sort()).toEqual(failed.sort());
  });
});

// ── Fix pass ────────────────────────────────────────────────────────────────
describe('fixes after the review', () => {
  /** A cancelled order paid late, whose automatic refund Razorpay refused. */
  async function refused(s: Shop) {
    const { orderId, rzpOrder } = await opened(s);
    await transitionOrder(orderId, 'CANCELLED_BY_CUSTOMER');
    const pay = rzp.pay(rzpOrder);
    front.refundError = 'Your account does not have enough balance to carry out the refund operation.';
    await send(s, 'payment.captured', { payment: pay });
    front.refundError = null;
    const [row] = await refunds(orderId);
    expect(row!.status).toBe('FAILED');
    return { orderId, pay, refundId: row!.id };
  }
  const retry = async (id: string) => {
    const r = await retryRefund(post(), ctx({ id }));
    return { status: r.status, body: r.status === 401 || r.status === 403 ? null : ((await r.json()) as Pay) };
  };

  it('N8: a super admin sends a failed automatic refund again; pressed twice it still pays once', async () => {
    const s = await shop();
    const { orderId, pay, refundId } = await refused(s);
    h.session = { user: { id: customerId, role: 'ADMIN' } };
    expect((await retry(refundId)).status).toBe(403);
    expect(rzp.refundsOf(pay.id)).toHaveLength(0);
    asAdmin();
    const two = await Promise.all([retry(refundId), retry(refundId)]);
    expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
    expect([rzp.refundsOf(pay.id).length, heldPaise(pay), await status(orderId)]).toEqual([1, 0, 'REFUNDED']);
    expect((await refunds(orderId)).map((r) => r.status).sort()).toEqual(['COMPLETED', 'FAILED']);
    expect((await retry(refundId)).status).toBe(409);
    expect(await prisma.auditLog.count({ where: { action: 'razorpay.refund.retry', after: { path: ['retryOf'], equals: refundId } } })).toBe(1);
  });

  it('N8: a retry whose answer is lost is finished by the job, not sent as a third refund', async () => {
    const s = await shop();
    const { orderId, pay, refundId } = await refused(s);
    asAdmin();
    front.lateRefunds = 1;
    expect(await retry(refundId)).toMatchObject({ status: 200, body: { status: 'PENDING' } });
    expect((await retry(refundId)).status).toBe(409);
    await new Promise((r) => setTimeout(r, 1500));
    await age(orderId);
    await job();
    expect([rzp.refundsOf(pay.id).length, heldPaise(pay), await status(orderId)]).toEqual([1, 0, 'REFUNDED']);
  });

  it('N8: nothing is sent when the Dashboard already returned the money, or Razorpay cannot be asked', async () => {
    const s = await shop();
    const { orderId, pay, refundId } = await refused(s);
    asAdmin();
    front.down.set(s.keyId, 'drop');
    expect((await retry(refundId)).status).toBe(502);
    front.down.clear();
    const { razorpayRequest } = await import('@/server/payments/razorpay-api');
    await razorpayRequest({ keyId: s.keyId, keySecret: s.secret }, 'POST', `/payments/${pay.id}/refund`, { body: { amount: 30000 }, headers: { 'X-Refund-Idempotency': `dash_${uid()}xxxxx` } });
    const posts = front.refundPosts.length;
    expect((await retry(refundId)).status).toBe(409);
    expect(front.refundPosts.length).toBe(posts);
    expect(await status(orderId)).toBe('REFUNDED');
  });

  it('N8: an extra payment whose only refund was a failed operator refund is still returned by the job', async () => {
    const s = await shop();
    const { orderId, paymentId, pay } = await paid(s);
    await deliver(orderId);
    front.refundError = 'refused';
    await refund(orderId, 100);
    front.refundError = null;
    await prisma.payment.update({ where: { id: paymentId }, data: { extraCapturedAt: new Date() } });
    await job();
    expect(heldPaise(pay)).toBe(0);
  });

  it('N9: refunded by hand to the wallet before the late payment was noticed: not refunded a second time', async () => {
    const s = await shop();
    const start = await balance();
    const { orderId, rzpOrder } = await opened(s);
    const repair = await crashOn('OrderStatusEvent', 'INSERT', `NEW."orderId" = '${orderId}' AND NEW."status" = 'RECEIVED'`);
    const pay = rzp.pay(rzpOrder);
    await send(s, 'payment.captured', { payment: pay });
    await repair();
    await transitionOrder(orderId, 'CANCELLED_BY_CUSTOMER');
    const [byHand] = await Promise.all([refund(orderId, 300, 'WALLET'), job(), job()]);
    await job();
    const toWallet = ((await balance()) - start) * 100;
    expect(toWallet).toBe(byHand.status === 200 ? 30000 : 0);
    expect(toWallet + 30000 - heldPaise(pay), 'returned once').toBe(30000);
  });

  it('N4: a wrong amount is counted for both consoles until it is refunded in the Dashboard', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    const count = async () => (await razorpayAttention(s.id)).amountMismatches;
    expect(await count()).toBe(0);
    const pay = rzp.pay(rzpOrder, { amount: 29900 });
    await send(s, 'payment.captured', { payment: pay });
    expect([await count(), await status(orderId)]).toEqual([1, 'PAYMENT_PENDING']);
    expect((await payments(orderId))[0]!.errorMessage).toContain(pay.id);
    asAdmin();
    expect((await (await platformAttention(new Request('http://x/') as never)).json()).amountMismatches).toBeGreaterThan(0);
    Object.assign(pay, { status: 'refunded' });
    await age(orderId);
    await job();
    expect(await count()).toBe(0);
  });

  it('N6: one broken payment row does not stop the payments behind it', async () => {
    const s = await shop();
    const [bad, good] = [await opened(s), await opened(s)];
    rzp.pay(good.rzpOrder);
    await age(good.orderId);
    await prisma.$executeRaw`UPDATE "Payment" SET "updatedAt" = now() - interval '9 days' WHERE "orderId" = ${bad.orderId}`;
    const repair = await crashOn('Payment', 'UPDATE', `NEW."id" = '${bad.paymentId}'`);
    const out = await job();
    await repair();
    expect(out.payments).toMatchObject({ failed: 1 });
    expect(await status(good.orderId)).toBe('RECEIVED');
  });

  it('N6: one broken order does not stop the unpaid job', async () => {
    const s = await shop();
    const orders = [await opened(s), await opened(s), await opened(s)];
    const past = new Date(Date.now() - 2 * 3_600_000);
    for (const o of orders) {
      await prisma.order.update({ where: { id: o.orderId }, data: { createdAt: past } });
      await prisma.payment.updateMany({ where: { orderId: o.orderId }, data: { createdAt: past } });
    }
    const repair = await crashOn('Payment', 'UPDATE', `NEW."id" = '${orders[1]!.paymentId}'`);
    expect((await unpaidJob(post({}, { 'x-internal-secret': 'qa-cron' }))).status).toBe(200);
    await repair();
    expect(await Promise.all(orders.map((o) => status(o.orderId)))).toEqual(['PAYMENT_FAILED', 'PAYMENT_PENDING', 'PAYMENT_FAILED']);
  });

  it('N13: keys that stop working are reported once for the account, not once per payment or minute', async () => {
    const s = await shop();
    const orders = [await opened(s), await opened(s)];
    rzp.revokeKey(s.keyId);
    for (let i = 0; i < 2; i++) {
      for (const o of orders) await age(o.orderId);
      await job();
    }
    const owner = await prisma.restaurant.findUniqueOrThrow({ where: { id: s.id }, include: { owner: true } });
    expect(mails(/keys stopped working/).filter(([m]) => m.to === owner.owner!.email)).toHaveLength(1);
    expect(await status(orders[0]!.orderId)).toBe('PAYMENT_PENDING');
  });

  it('an outage is not reported as broken keys', async () => {
    const s = await shop();
    const o = await opened(s);
    front.down.set(s.keyId, 'drop');
    await age(o.orderId);
    await job();
    expect(mails(/keys stopped working/)).toHaveLength(0);
  });

  it('gateway switch: Razorpay cannot be asked, or the key was replaced since: PhonePe never opens over a possible payment', async () => {
    const s = await shop();
    const { orderId, rzpOrder } = await opened(s);
    await switchToPhonePe(s);
    front.down.set(s.keyId, 'drop');
    expect((await payNow(orderId)).status).toBe(409);
    front.down.clear();
    rzp.pay(rzpOrder);
    rzp.addKey(`${s.keyId}n`, 'new', s.keyId);
    rzp.revokeKey(s.keyId);
    await saveRazorpayKeys(s.id, { keyId: `${s.keyId}n`, keySecret: 'new', webhookSecret: 'w-new' }, {});
    await disconnectRazorpay(s);
    expect((await payNow(orderId)).status).toBe(409);
    expect(await status(orderId)).toBe('RECEIVED');
    const unpaid = await opened(await shop());
    expect((await payNow(unpaid.orderId)).status).toBe(200);
  });

  it('transitionOrder with `from` refuses when the order has moved on', async () => {
    const o = await newOrder(await shop(), { status: 'RECEIVED' });
    await expect(transitionOrder(o.id, 'CANCELLED_BY_ADMIN', { from: 'PAYMENT_FAILED' })).rejects.toThrow(/no longer PAYMENT_FAILED/);
    expect(await status(o.id)).toBe('RECEIVED');
  });

  it('nothing in this file reached outside localhost except the canned PhonePe answers', () => {
    expect(front.outside.filter((x) => !/oauth\/token|checkout\/v2\/pay/.test(x))).toEqual([]);
  });
});
