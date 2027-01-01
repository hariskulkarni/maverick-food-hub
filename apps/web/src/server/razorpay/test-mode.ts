/**
 * Razorpay Test Mode on the live site. A restaurant saves test keys next to its live ones and runs the real
 * checkout, webhook, refund and payment link against them, before or while customers pay with live keys.
 *
 * Test money stays out of the books by construction: its own credential row, its own webhook URL and its own
 * table, with no reference to orders. Nothing here reads or writes Order, Payment or Refund.
 * Whole orders in test mode are something else: see payments/mode.ts. They use the same keys and webhook URL.
 */
import crypto from 'node:crypto';
import { readBodyCapped } from '@/server/pg/webhook-auth';
import type { RazorpayTestPayment } from '@prisma/client';
import { z } from 'zod';
import { brand } from '@/lib/brand';
import type { RzpTestPayment, RzpTestStatus } from '@/lib/razorpay-types';
import { encryptJSON } from '../crypto';
import { prisma } from '../db';
import { secretMatches } from '../http/secret-compare';
import { log } from '../log';
import { RazorpayApiError, razorpayRequest, type RazorpayCreds } from '../payments/razorpay-api';
import { maskKeyId, RAZORPAY_WEBHOOK_EVENTS, razorpayWebhookUrl, readRazorpayRow, TEST_OWNER } from '../payments/razorpay-creds';

const PROVIDER = 'RAZORPAY_TEST' as const;
const LINK_MS = 20 * 60_000; // Razorpay's minimum life is 15 minutes
const MAX_BODY = 256 * 1024;

/** A refusal the person at the screen can read. */
export class TestModeError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const where = (restaurantId: string) => ({ restaurantId_provider: { restaurantId, provider: PROVIDER } });

async function loadKeys(restaurantId: string) {
  const row = await prisma.integrationCredential.findUnique({ where: where(restaurantId) });
  const keys = row && readRazorpayRow(row)?.current;
  // Checked on every use, not only when saved: no code path here may ever run on live keys.
  return keys && keys.keyId.startsWith('rzp_test_') ? keys : null;
}

async function needKeys(restaurantId: string) {
  const keys = await loadKeys(restaurantId);
  if (!keys) throw new TestModeError('Save your Razorpay test keys first.', 409);
  return keys;
}

/** Turns a gateway problem into words. "Unknown" is said as such: the caller checks again instead of repeating. */
async function ask<T>(creds: RazorpayCreds, method: 'GET' | 'POST', path: string, opts?: Parameters<typeof razorpayRequest>[3]): Promise<T> {
  try {
    return await razorpayRequest<T>(creds, method, path, opts);
  } catch (e) {
    if (!(e instanceof RazorpayApiError)) throw e;
    if (e.status === 401) throw new TestModeError('Razorpay did not accept the test keys. Copy them again in Test Mode.', 422);
    throw new TestModeError(e.definite ? `Razorpay said no: ${e.message}` : 'Razorpay did not answer in time. Press Check again before you repeat this.', e.definite ? 422 : 502);
  }
}

export async function saveTestKeys(restaurantId: string, input: { keyId: string; keySecret: string; webhookSecret: string }, userId?: string): Promise<void> {
  if (!/^rzp_test_\w+$/.test(input.keyId)) throw new TestModeError('A test Key ID starts with rzp_test_. Switch the Razorpay Dashboard to Test Mode and copy it again.');
  await ask(input, 'GET', '/orders?count=1');
  const data = {
    status: 'CONNECTED' as const,
    configEncrypted: encryptJSON({ keyId: input.keyId, keySecret: input.keySecret, webhookSecret: input.webhookSecret }),
    summary: { keyId: maskKeyId(input.keyId) },
    lastTestedAt: new Date(),
    lastError: null,
  };
  await prisma.integrationCredential.upsert({ where: where(restaurantId), update: data, create: { ...data, restaurantId, provider: PROVIDER, createdById: userId ?? null } });
}

export async function removeTestKeys(restaurantId: string): Promise<void> {
  await prisma.integrationCredential.deleteMany({ where: { restaurantId, provider: PROVIDER } });
}

const view = (p: RazorpayTestPayment): RzpTestPayment => ({
  id: p.id,
  kind: p.kind as RzpTestPayment['kind'],
  status: p.status as RzpTestPayment['status'],
  amountPaise: p.amountPaise,
  refundedPaise: p.refundedPaise,
  refundStatus: p.refundStatus as RzpTestPayment['refundStatus'],
  gatewayPaymentId: p.gatewayPaymentId,
  linkUrl: p.linkUrl,
  createdAt: p.createdAt.toISOString(),
});

export async function testModeStatus(restaurantId: string): Promise<RzpTestStatus> {
  const keys = await loadKeys(restaurantId);
  // Other keys may be another Razorpay account, so only what these keys did counts.
  const mine = { restaurantId, keyId: keys?.keyId ?? '' };
  const any = async (w: object) => (await prisma.razorpayTestPayment.count({ where: { ...mine, ...w } })) > 0;
  const [payments, payment, webhook, refund, refundWebhook, link] = await Promise.all([
    prisma.razorpayTestPayment.findMany({ where: mine, orderBy: { createdAt: 'desc' }, take: 20 }),
    any({ kind: 'CHECKOUT', status: 'PAID', signatureOkAt: { not: null } }),
    any({ paymentEventAt: { not: null } }),
    any({ refundStatus: 'COMPLETED' }),
    any({ refundEventAt: { not: null } }),
    any({ kind: 'LINK', status: 'PAID' }),
  ]);
  return {
    keyIdMasked: keys ? maskKeyId(keys.keyId) : null,
    webhookUrl: razorpayWebhookUrl(TEST_OWNER + restaurantId),
    webhookEvents: RAZORPAY_WEBHOOK_EVENTS,
    checks: [
      { id: 'keys', ok: !!keys },
      { id: 'payment', ok: payment },
      { id: 'webhook', ok: webhook },
      { id: 'refund', ok: refund },
      { id: 'refundWebhook', ok: refundWebhook },
      { id: 'link', ok: link },
    ],
    payments: payments.map(view),
  };
}

const Opened = z.object({ id: z.string(), amount: z.number().int(), short_url: z.string().startsWith('https://').optional() });

/** Open a checkout, or a payment link like the one a rider shows at the door. */
export async function startTestPayment(restaurantId: string, kind: 'CHECKOUT' | 'LINK', amountPaise: number, userId?: string) {
  const keys = await needKeys(restaurantId);
  const row = await prisma.razorpayTestPayment.create({ data: { restaurantId, keyId: keys.keyId, kind, amountPaise, createdById: userId ?? null } });
  try {
    const opened = Opened.parse(
      kind === 'CHECKOUT'
        ? await ask(keys, 'POST', '/orders', { body: { amount: amountPaise, currency: 'INR', receipt: row.id, notes: { testPaymentId: row.id } } })
        : await ask(keys, 'POST', '/payment_links', {
            body: {
              amount: amountPaise,
              currency: 'INR',
              accept_partial: false,
              expire_by: Math.floor((Date.now() + LINK_MS) / 1000),
              reference_id: row.id,
              description: `${brand.name} test payment`,
              notify: { sms: false, email: false },
              reminder_enable: false,
              notes: { testPaymentId: row.id },
            },
          }),
    );
    const saved = await prisma.razorpayTestPayment.update({
      where: { id: row.id },
      data: kind === 'CHECKOUT' ? { gatewayOrderId: opened.id } : { gatewayLinkId: opened.id, linkUrl: opened.short_url },
    });
    return { payment: view(saved), publicKey: keys.keyId, gatewayOrderId: saved.gatewayOrderId };
  } catch (e) {
    await prisma.razorpayTestPayment.update({ where: { id: row.id }, data: { status: 'FAILED' } });
    throw e;
  }
}

async function ownRow(restaurantId: string, id: string) {
  const row = await prisma.razorpayTestPayment.findFirst({ where: { id, restaurantId } });
  if (!row) throw new TestModeError('Test payment not found.', 404);
  const keys = await needKeys(restaurantId);
  if (row.keyId !== keys.keyId) throw new TestModeError('This test was made with other keys. Start a new one.', 409);
  return { row, keys };
}

const Pay = z.object({ id: z.string(), order_id: z.string().nullish(), amount: z.number().int(), status: z.string(), amount_refunded: z.number().int().nullish() });
type Pay = z.infer<typeof Pay>;
const many = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item) });
const LinkState = z.object({ payments: z.array(z.object({ payment_id: z.string() })).nullish() });
const RefundRow = z.object({ status: z.string() });
const MONEY_IN = ['captured', 'refunded'];

async function gatewayPayments(keys: RazorpayCreds, row: RazorpayTestPayment): Promise<Pay[]> {
  if (row.gatewayOrderId) return many(Pay).parse(await ask(keys, 'GET', `/orders/${row.gatewayOrderId}/payments`)).items;
  if (!row.gatewayLinkId) return [];
  const { payments } = LinkState.parse(await ask(keys, 'GET', `/payment_links/${row.gatewayLinkId}`));
  return Promise.all((payments ?? []).map(async (p) => Pay.parse(await ask(keys, 'GET', `/payments/${p.payment_id}`))));
}

/** Read the truth from Razorpay, as real payments do: the browser and the webhook only say when to look. */
async function refresh(keys: RazorpayCreds, row: RazorpayTestPayment): Promise<RazorpayTestPayment> {
  let seen = await gatewayPayments(keys, row);
  const waiting = seen.find((p) => p.status === 'authorized' && p.amount === row.amountPaise);
  if (waiting && !seen.some((p) => MONEY_IN.includes(p.status))) {
    // Accounts set to manual capture. The next read decides, whatever this call answers.
    await razorpayRequest(keys, 'POST', `/payments/${waiting.id}/capture`, { body: { amount: row.amountPaise, currency: 'INR' } }).catch(() => {});
    seen = await gatewayPayments(keys, row);
  }
  const paid = seen.find((p) => MONEY_IN.includes(p.status) && p.amount === row.amountPaise);
  if (!paid) {
    // A declined attempt does not close the order at Razorpay, so it can still be paid.
    const status = seen.some((p) => p.status === 'authorized') ? 'AUTHORIZED' : seen.some((p) => p.status === 'failed') ? 'FAILED' : 'OPEN';
    return prisma.razorpayTestPayment.update({ where: { id: row.id }, data: { status } });
  }
  const refunds = paid.amount_refunded || row.refundStatus ? many(RefundRow).parse(await ask(keys, 'GET', `/payments/${paid.id}/refunds`)).items : [];
  const refundStatus = !refunds.length
    ? null
    : refunds.some((r) => r.status === 'pending') ? 'PENDING' : refunds.some((r) => r.status === 'processed') ? 'COMPLETED' : 'FAILED';
  return prisma.razorpayTestPayment.update({
    where: { id: row.id },
    data: { status: 'PAID', gatewayPaymentId: paid.id, refundedPaise: paid.amount_refunded ?? 0, refundStatus },
  });
}

export async function checkTestPayment(restaurantId: string, id: string): Promise<RzpTestPayment> {
  const { row, keys } = await ownRow(restaurantId, id);
  return view(await refresh(keys, row));
}

/** The browser came back from the checkout with a signed payment id, as after a real order. */
export async function confirmTestPayment(restaurantId: string, id: string, gatewayPaymentId: string, signature: string): Promise<RzpTestPayment> {
  const { row, keys } = await ownRow(restaurantId, id);
  const expected = crypto.createHmac('sha256', keys.keySecret).update(`${row.gatewayOrderId}|${gatewayPaymentId}`).digest('hex');
  if (!row.gatewayOrderId || !secretMatches(signature, expected)) throw new TestModeError('The payment proof from the browser does not match your key secret.');
  await prisma.razorpayTestPayment.update({ where: { id }, data: { signatureOkAt: new Date() } });
  return view(await refresh(keys, row));
}

export async function refundTestPayment(restaurantId: string, id: string, amountPaise: number): Promise<RzpTestPayment> {
  const { row, keys } = await ownRow(restaurantId, id);
  if (row.status !== 'PAID' || !row.gatewayPaymentId) throw new TestModeError('Only a paid test payment can be refunded.', 409);
  if (amountPaise > row.amountPaise - row.refundedPaise) throw new TestModeError('That is more than what is left to refund.');
  await ask(keys, 'POST', `/payments/${row.gatewayPaymentId}/refund`, {
    body: { amount: amountPaise, speed: 'normal', notes: { testPaymentId: row.id } },
    // Same balance, same key: a second press repeats this refund instead of making another.
    headers: { 'X-Refund-Idempotency': `test-${row.id}-${row.refundedPaise}` },
  });
  return view(await refresh(keys, { ...row, refundStatus: 'PENDING' }));
}

const Named = z.object({ entity: z.object({ id: z.string(), order_id: z.string().nullish(), payment_id: z.string().nullish() }).passthrough() });
const Event = z.object({ event: z.string(), payload: z.record(z.string(), z.unknown()) });

/** POST /api/payments/rzp/webhook/test_<restaurantId>. Null: signed, but not about a payment of this screen. */
export async function handleRazorpayTestWebhook(req: Request, restaurantId: string): Promise<Response | null> {
  const raw = (await readBodyCapped(req, MAX_BODY))?.toString('utf8');
  if (raw === undefined) return Response.json({ error: 'Invalid signature' }, { status: 400 });
  const signature = req.headers.get('x-razorpay-signature');
  const keys = signature ? await loadKeys(restaurantId) : null;
  if (!keys?.webhookSecret || !secretMatches(signature, crypto.createHmac('sha256', keys.webhookSecret).update(raw).digest('hex'))) {
    return Response.json({ error: 'Invalid signature' }, { status: 400 });
  }
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    /* ignored below */
  }
  const parsed = Event.safeParse(body);
  if (!parsed.success) return null;
  const of = (kind: string) => Named.safeParse(parsed.data.payload[kind]).data?.entity;
  const [payment, order, link, refund] = ['payment', 'order', 'payment_link', 'refund'].map(of);
  const orderId = payment?.order_id ?? order?.id;
  const payId = payment?.id ?? refund?.payment_id;
  const or = [
    ...(orderId ? [{ gatewayOrderId: orderId }] : []),
    ...(link ? [{ gatewayLinkId: link.id }] : []),
    ...(payId ? [{ gatewayPaymentId: payId }] : []),
  ];
  const row = or.length ? await prisma.razorpayTestPayment.findFirst({ where: { restaurantId, keyId: keys.keyId, OR: or } }) : null;
  if (!row) return null;
  const now = new Date();
  const saved = await prisma.razorpayTestPayment.update({
    where: { id: row.id },
    data: parsed.data.event.startsWith('refund.') ? { refundEventAt: now, refundStatus: row.refundStatus ?? 'PENDING' } : { paymentEventAt: now },
  });
  await refresh(keys, saved).catch((e) => log.warn({ testPaymentId: row.id, err: (e as Error).message }, 'razorpay test mode: event noted, state not read'));
  return Response.json({ ok: true });
}
