/** Test Mode on the live site: real flow against the fake gateway, and proof that it cannot touch the books. */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  return { session: null as unknown };
});
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));

import crypto from 'node:crypto';
import { DELETE, GET, PUT } from '@/app/api/admin/razorpay/test/route';
import { POST as open } from '@/app/api/admin/razorpay/test/payments/route';
import { POST as act } from '@/app/api/admin/razorpay/test/payments/[id]/route';
import { POST as webhookRoute } from '@/app/api/payments/rzp/webhook/[credentialId]/route';
import type { RzpTestPayment, RzpTestStatus } from '@/lib/razorpay-types';
import { prisma } from '@/server/db';
import { testAndSave } from '@/server/integrations';
import { listRazorpayOwners, razorpaySetupStatus, resolveRazorpayForNew } from '@/server/payments/razorpay-creds';
import { uid } from './fixtures';
import { signedEvent, startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

type Shop = { id: string; ownerId: string; keyId: string; secret: string; hook: string };
let rzp: FakeRazorpay;

async function shop(): Promise<Shop> {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `tm-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `tm-${id}`, name: `TM ${id}`, status: 'ACTIVE', ownerUserId: owner.id } });
  const s = { id: r.id, ownerId: owner.id, keyId: `rzp_test_${id}`, secret: `s-${id}`, hook: `hook-secret-${id}` };
  rzp.addKey(s.keyId, s.secret);
  return s;
}
const as = (s: Shop) => void (h.session = { user: { id: s.ownerId, role: 'ADMIN' } });
const req = (body?: unknown, method = 'POST') => new Request('http://x/', { method, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async <T,>(r: Response | Promise<Response>) => { const x = await r; return { status: x.status, body: (await x.json()) as T & { error?: string } }; };
const save = (s: Shop) => json<RzpTestStatus>(PUT(req({ keyId: s.keyId, keySecret: s.secret, webhookSecret: s.hook }, 'PUT')));
const start = (kind = 'CHECKOUT', amountPaise = 1000) => json<{ payment: RzpTestPayment; publicKey: string; gatewayOrderId: string }>(open(req({ kind, amountPaise })));
const on = (id: string, body: unknown) => json<RzpTestPayment>(act(req(body), { params: Promise.resolve({ id }) }));
const proof = (s: Shop, order: string, pay: string) => crypto.createHmac('sha256', s.secret).update(`${order}|${pay}`).digest('hex');
const send = (credentialId: string, event: string, payload: Record<string, unknown>, secret: string) => {
  const { body, headers } = signedEvent(event, payload, secret);
  return webhookRoute(new Request('http://x', { method: 'POST', body, headers }), { params: Promise.resolve({ credentialId }) });
};
const checks = async () => Object.fromEntries((await json<RzpTestStatus>(GET(req(undefined, 'GET')))).body.checks.map((c) => [c.id, c.ok]));

beforeAll(async () => { rzp = await startFakeRazorpay(); });
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await rzp.close(); await prisma.$disconnect(); });

describe('Test Mode', () => {
  it('runs payment, webhook, part and full refund, and link without touching the books', async () => {
    const s = await shop();
    as(s);
    const books = () => Promise.all([prisma.order.count(), prisma.payment.count(), prisma.refund.count(), prisma.paymentWebhookEvent.count()]);
    const before = await books();
    expect((await save(s)).status).toBe(200);

    const { body: { payment, publicKey, gatewayOrderId } } = await start();
    expect(publicKey).toBe(s.keyId);
    const pay = rzp.pay(gatewayOrderId, { status: 'authorized' });
    expect((await on(payment.id, { action: 'confirm', paymentId: pay.id, signature: 'forged' })).status).toBe(400);
    const paid = await on(payment.id, { action: 'confirm', paymentId: pay.id, signature: proof(s, gatewayOrderId, pay.id) });
    expect(paid.body).toMatchObject({ status: 'PAID', gatewayPaymentId: pay.id, refundStatus: null });

    expect((await send(`test_${s.id}`, 'payment.captured', { payment: pay }, 'wrong')).status).toBe(400);
    expect(await checks()).toMatchObject({ keys: true, payment: true, webhook: false });
    expect((await send(`test_${s.id}`, 'payment.captured', { payment: pay }, s.hook)).status).toBe(200);

    rzp.refundsSettleAs('pending');
    expect((await on(payment.id, { action: 'refund', amountPaise: 400 })).body).toMatchObject({ refundedPaise: 400, refundStatus: 'PENDING' });
    rzp.refundsSettleAs('processed');
    expect((await on(payment.id, { action: 'refund', amountPaise: 700 })).status).toBe(400);
    await on(payment.id, { action: 'refund', amountPaise: 600 });
    const refunds = rzp.refundsOf(pay.id);
    expect(refunds).toHaveLength(2);
    refunds.forEach((r) => (r.status = 'processed'));
    await send(`test_${s.id}`, 'refund.processed', { refund: refunds[0] }, s.hook);

    const link = (await start('LINK')).body.payment;
    expect(link.linkUrl).toMatch(/^https:/);
    const row = await prisma.razorpayTestPayment.findUniqueOrThrow({ where: { id: link.id } });
    rzp.payLink(row.gatewayLinkId!);
    expect((await on(link.id, { action: 'check' })).body.status).toBe('PAID');

    expect(await checks()).toEqual({ keys: true, payment: true, webhook: true, refund: true, refundWebhook: true, link: true });
    expect(await books()).toEqual(before);
    // The real side does not know these keys exist.
    expect(await resolveRazorpayForNew(s.id, false)).toBeNull();
    expect((await listRazorpayOwners()).some((o) => o.creds.keyId === s.keyId)).toBe(false);
  });

  it('a declined payment is not paid, and can still be paid', async () => {
    const s = await shop();
    as(s);
    await save(s);
    const { payment, gatewayOrderId } = (await start()).body;
    rzp.pay(gatewayOrderId, { status: 'failed' });
    expect((await on(payment.id, { action: 'check' })).body.status).toBe('FAILED');
    expect((await on(payment.id, { action: 'refund', amountPaise: 1000 })).status).toBe(409);
    rzp.pay(gatewayOrderId);
    expect((await on(payment.id, { action: 'check' })).body.status).toBe('PAID');
  });

  it('refuses live and wrong keys, other restaurants and signed-out callers', async () => {
    const [a, b] = [await shop(), await shop()];
    as(a);
    rzp.addKey('rzp_live_x', 'y');
    expect((await json(PUT(req({ keyId: 'rzp_live_x', keySecret: 'y', webhookSecret: a.hook }, 'PUT')))).status).toBe(400);
    expect((await save({ ...a, secret: 'no' })).status).toBe(422);
    expect((await start()).status).toBe(409);
    await save(a);
    const { payment } = (await start()).body;
    as(b);
    await save(b);
    expect((await on(payment.id, { action: 'check' })).status).toBe(404);
    // An admin cannot name another restaurant.
    const seen = await json<RzpTestStatus>(GET(new Request(`http://x/?restaurantId=${a.id}`)));
    expect(seen.body.payments).toEqual([]);
    h.session = null;
    expect((await start()).status).toBe(401);
  });

  it('new keys start the checks again, and removing them closes the webhook', async () => {
    const s = await shop();
    as(s);
    await save(s);
    const { payment } = (await start()).body;
    const next = { ...s, keyId: `${s.keyId}n` };
    rzp.addKey(next.keyId, next.secret);
    const r = await save(next);
    expect(r.body.payments).toEqual([]);
    expect(JSON.stringify(r.body)).not.toContain(s.hook);
    expect((await on(payment.id, { action: 'check' })).status).toBe(409);
    expect((await json<RzpTestStatus>(DELETE(req(undefined, 'DELETE')))).body.keyIdMasked).toBeNull();
    expect((await send(`test_${s.id}`, 'payment.captured', {}, s.hook)).status).toBe(400);
  });
});

describe('which keys take real orders', () => {
  it('live site: live keys only. Demo site: test keys only, with its own webhook address', async () => {
    const s = await shop();
    const live = { keyId: `rzp_live_${uid()}`, keySecret: 'k', webhookSecret: 'w' };
    rzp.addKey(live.keyId, 'k');
    const test = { keyId: s.keyId, keySecret: s.secret, webhookSecret: 'w' };
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DEMO_MODE', '');
    expect(await testAndSave(s.id, 'RAZORPAY', test)).toMatchObject({ ok: false, error: expect.stringContaining('Test Mode') });
    vi.stubEnv('NODE_ENV', 'test'); // reach the fake gateway; the demo rule does not depend on it
    vi.stubEnv('DEMO_MODE', 'true');
    vi.stubEnv('NEXTAUTH_URL', 'https://demo.example.test');
    expect(await testAndSave(s.id, 'RAZORPAY', live)).toMatchObject({ ok: false, error: expect.stringContaining('demo site') });
    expect(await testAndSave(s.id, 'RAZORPAY', test)).toMatchObject({ ok: true });
    expect(await razorpaySetupStatus(s.id)).toMatchObject({ site: 'demo', mode: 'test', acceptingPayments: true, webhookUrl: `https://demo.example.test/api/payments/rzp/webhook/${s.id}` });
  });
});
