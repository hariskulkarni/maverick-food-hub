/**
 * Real-Postgres proof for the Razorpay money rules (A1 invariants R8-R13, R18): refunds never go out twice or
 * vanish, settlement never pays a restaurant twice, disputes are never missed, and the read routes are tenant bound.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const emails = vi.hoisted(() => vi.fn(async (_: { to: string; subject: string; body: string }) => ({ ok: true })));
const who = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  return { session: null as unknown, restaurantId: '' };
});
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: emails } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => who.session) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: who.restaurantId }) }), headers: async () => new Headers() }));

import { prisma } from '@/server/db';
import { saveRazorpayKeys } from '@/server/payments/razorpay-creds';
import { NOT_ACCEPTED } from '@/server/payments/razorpay-reconcile';
import { buildSettlementReport } from '@/server/settlement';
import { refundOrder } from '@/server/refunds';
import { applyRazorpayRefundEntity, autoRefundRazorpay, recheckRazorpayRefund, refundRazorpayPayment, sweepRazorpayRefunds } from '@/server/razorpay/refunds';
import { applyRazorpayDisputeEntity } from '@/server/razorpay/disputes';
import { runRazorpayDaily } from '@/server/razorpay/daily';
import { GET as adminList } from '@/app/api/admin/razorpay/[list]/route';
import { GET as adminAttention } from '@/app/api/admin/razorpay/attention/route';
import { GET as platformList } from '@/app/api/platform/razorpay/[list]/route';
import { GET as platformAttention } from '@/app/api/platform/razorpay/attention/route';
import { POST as recheckRefund } from '@/app/api/platform/razorpay/refunds/[id]/recheck/route';
import { PATCH as settlePayout } from '@/app/api/platform/rider-payouts/[id]/route';
import { uid } from './fixtures';
import { startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

type Shop = { restaurantId: string; branchId: string; ownerUserId: string; keyId: string };
type PaymentOpts = { extra?: boolean; status?: 'CAPTURED' | 'AUTHORIZED' | 'PENDING'; owner?: string | null; provider?: string; fee?: number; tax?: number };
let rzp: FakeRazorpay;
let A: Shop;
let B: Shop;
let customerId = '';

const soon = () => ({ deadline: Date.now() + 30_000 });
const refundsOf = (orderId: string) => prisma.refund.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
const orderStatus = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
const age = (id: string, minutes: number) => prisma.refund.update({ where: { id }, data: { createdAt: new Date(Date.now() - minutes * 60_000), providerData: { provider: 'razorpay' } } });

async function shop(): Promise<Shop> {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `own-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `rz-${id}`, name: `Shop ${id}`, status: 'ACTIVE', ownerUserId: owner.id, commissionPct: 10, paymentFeePct: 2 } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `rzb-${id}`, line1: 'x', city: 'Pune', postalCode: '411001' } });
  const keyId = `rzp_test_${id}`;
  rzp.addKey(keyId, `s-${id}`);
  await saveRazorpayKeys(r.id, { keyId, keySecret: `s-${id}`, webhookSecret: `w-${id}` }, {});
  return { restaurantId: r.id, branchId: b.id, ownerUserId: owner.id, keyId };
}

/** A payment that really exists at the fake gateway and is recorded the way the capture writer records it. */
async function gatewayPayment(s: Shop, orderId: string, rupees: number, o: PaymentOpts = {}) {
  const keys = (await import('@/server/payments/razorpay-creds')).razorpayOwnerById;
  const { creds } = (await keys(s.restaurantId))!;
  const { razorpayRequest } = await import('@/server/payments/razorpay-api');
  const go = await razorpayRequest<{ id: string }>(creds, 'POST', '/orders', { body: { amount: rupees * 100, currency: 'INR', receipt: uid() } });
  const pay = rzp.pay(go.id);
  const row = await prisma.payment.create({
    data: {
      orderId, method: 'RAZORPAY', amount: rupees, providerName: o.provider ?? 'razorpay', providerRef: go.id, gatewayPaymentId: pay.id, gatewayKeyId: s.keyId,
      status: o.status ?? (o.extra ? 'AUTHORIZED' : 'CAPTURED'), extraCapturedAt: o.extra ? new Date() : null,
      credentialOwnerId: o.owner === undefined ? s.restaurantId : o.owner, gatewayFeePaise: o.fee, gatewayTaxPaise: o.tax,
    },
  });
  return { ...row, gatewayPaymentId: pay.id as string };
}

async function order(s: Shop, status = 'DELIVERED', rupees = 300, method = 'RAZORPAY') {
  return prisma.order.create({
    data: { code: `RZ-${uid()}`, branchId: s.branchId, customerId, subtotal: rupees, total: rupees, paymentMethod: method as never, status: status as never },
  });
}
async function paid(s: Shop, status = 'DELIVERED', o: PaymentOpts = {}) {
  const ord = await order(s, status);
  return { orderId: ord.id, payment: await gatewayPayment(s, ord.id, 300, o) };
}
const toSource = (orderId: string, amount: number) => refundOrder({ orderId, amount, destination: 'ORIGINAL_PAYMENT', actorId: null });
const toWallet = (orderId: string, amount: number) => refundOrder({ orderId, amount, destination: 'WALLET', actorId: null });

beforeAll(async () => {
  rzp = await startFakeRazorpay();
  customerId = (await prisma.user.create({ data: { email: `c-${uid()}@test.invalid` } })).id;
  await prisma.user.create({ data: { role: 'SUPER_ADMIN', email: `sa-${uid()}@test.invalid` } });
  A = await shop();
  B = await shop();
});
afterAll(() => rzp.close());
beforeEach(() => {
  rzp.recover();
  rzp.refundsSettleAs('processed');
  emails.mockClear();
  emails.mockImplementation(async () => ({ ok: true }));
});

describe('refund: reserve, submit, confirm', () => {
  it('full refund: normal speed, our id as receipt, payment and order end REFUNDED', async () => {
    const { orderId, payment } = await paid(A);
    const r = await toSource(orderId, 300);
    expect(r.status).toBe('COMPLETED');
    expect(rzp.refundsOf(payment.gatewayPaymentId)).toMatchObject([{ amount: 30000, receipt: r.refundId, notes: { refundId: r.refundId } }]);
    expect(await orderStatus(orderId)).toBe('REFUNDED');
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('REFUNDED');
  });

  it('partial refund leaves the payment CAPTURED and the order DELIVERED', async () => {
    const { orderId, payment } = await paid(A);
    await toSource(orderId, 100);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('CAPTURED');
    expect(await orderStatus(orderId)).toBe('DELIVERED');
    await toSource(orderId, 200);
    expect(await orderStatus(orderId)).toBe('REFUNDED');
  });

  it('R9: accepted but unanswered, then an operator retry and the sweep: one gateway refund', async () => {
    const { orderId, payment } = await paid(A);
    rzp.fail('POST /payments/:id/refund', 'accept-then-drop');
    const first = await toSource(orderId, 100);
    expect(first).toMatchObject({ status: 'PENDING', note: expect.stringMatching(/waiting/i) });
    await expect(toSource(orderId, 100)).rejects.toThrow(/still waiting/);
    await age(first.refundId, 5);
    await sweepRazorpayRefunds(soon());
    expect(rzp.refundsOf(payment.gatewayPaymentId)).toHaveLength(1);
    expect(await refundsOf(orderId)).toMatchObject([{ status: 'COMPLETED', providerRef: rzp.refundsOf(payment.gatewayPaymentId)[0].id }]);
  });

  it.each(['500', '429', 'drop'] as const)('never reached (%s): stays PENDING and the sweep sends it once', async (mode) => {
    const { orderId, payment } = await paid(A);
    rzp.fail('POST /payments/:id/refund', mode);
    const { refundId } = await toSource(orderId, 300);
    expect(rzp.refundsOf(payment.gatewayPaymentId)).toHaveLength(0);
    await age(refundId, 5);
    await Promise.all([sweepRazorpayRefunds(soon()), sweepRazorpayRefunds(soon())]);
    expect(rzp.refundsOf(payment.gatewayPaymentId)).toHaveLength(1);
    expect(await orderStatus(orderId)).toBe('REFUNDED');
  });

  it('nothing is sent again while the list cannot be read', async () => {
    const { orderId, payment } = await paid(A);
    rzp.fail('POST /payments/:id/refund', 'accept-then-drop');
    const { refundId } = await toSource(orderId, 300);
    await age(refundId, 5);
    rzp.fail('GET /payments/:id/refunds', '500');
    const sent = rzp.count('POST /payments/:id/refund');
    expect(await recheckRazorpayRefund(refundId)).toEqual({ status: 'PENDING' });
    expect(rzp.count('POST /payments/:id/refund')).toBe(sent);
    expect(await recheckRazorpayRefund(refundId)).toEqual({ status: 'COMPLETED' });
    expect(rzp.refundsOf(payment.gatewayPaymentId)).toHaveLength(1);
  });

  it('R10: parallel refunds never exceed the payment, counted at the gateway', async () => {
    const { orderId, payment } = await paid(A);
    await Promise.allSettled([
      ...Array.from({ length: 6 }, () => refundRazorpayPayment({ paymentId: payment.id, amountPaise: 10000, reason: null, actorId: null })),
      ...Array.from({ length: 6 }, () => toWallet(orderId, 100)),
    ]);
    const rows = await refundsOf(orderId);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => r.status !== 'FAILED').reduce((s, r) => s + Number(r.amount), 0)).toBeLessThanOrEqual(300);
    const atGateway = rzp.refundsOf(payment.gatewayPaymentId);
    expect(atGateway).toHaveLength(rows.filter((r) => r.destination === 'ORIGINAL_PAYMENT').length);
  });

  it('R11: a refusal is FAILED with the reason, alerts, and frees the cap; PENDING holds it', async () => {
    const { orderId, payment } = await paid(A);
    rzp.revokeKey(A.keyId);
    await expect(toSource(orderId, 300)).rejects.toThrow(/Authentication failed/);
    rzp.addKey(A.keyId, `s-${A.keyId.slice(9)}`);
    expect(await refundsOf(orderId)).toMatchObject([{ status: 'FAILED', providerData: { error: 'Authentication failed' } }]);
    expect(await orderStatus(orderId)).toBe('DELIVERED');
    expect(emails.mock.calls.some(([m]) => /refund failed/i.test(m.subject))).toBe(true);
    rzp.refundsSettleAs('pending');
    expect((await toSource(orderId, 300)).status).toBe('PENDING');
    await expect(toWallet(orderId, 1)).rejects.toThrow(/already fully refunded/);
    expect(rzp.refundsOf(payment.gatewayPaymentId)).toHaveLength(1);
  });

  it('never credits the wallet for Razorpay money that never arrived', async () => {
    const o = await order(A, 'CANCELLED_BY_CUSTOMER');
    await prisma.payment.create({ data: { orderId: o.id, method: 'RAZORPAY', amount: 300, providerName: 'razorpay', providerRef: `order_${uid()}` } });
    await expect(toWallet(o.id, 300)).rejects.toThrow(/No payment was received/);
    expect(await refundsOf(o.id)).toHaveLength(0);
  });
});

describe('automatic refunds', () => {
  it('R8: late capture on a cancelled order: exactly one full refund, however often it is asked for', async () => {
    const { orderId, payment } = await paid(A, 'CANCELLED_BY_CUSTOMER');
    await prisma.payment.update({ where: { id: payment.id }, data: { extraCapturedAt: new Date() } });
    await Promise.all(Array.from({ length: 5 }, () => autoRefundRazorpay(payment.id, 'LATE_CAPTURE')));
    await autoRefundRazorpay(payment.id, 'LATE_CAPTURE');
    expect(rzp.refundsOf(payment.gatewayPaymentId)).toMatchObject([{ amount: 30000 }]);
    expect(await refundsOf(orderId)).toHaveLength(1);
    expect(await orderStatus(orderId)).toBe('REFUNDED');
    expect(emails.mock.calls.filter(([m]) => /Automatic Razorpay refund/.test(m.subject)).length).toBeGreaterThan(0);
  });

  it('extra capture: refunded in full, the live order and its own cap are untouched', async () => {
    const { orderId, payment } = await paid(A, 'DELIVERED');
    const extra = await gatewayPayment(A, orderId, 300, { extra: true });
    await autoRefundRazorpay(extra.id, 'EXTRA_CAPTURE');
    expect(await orderStatus(orderId)).toBe('DELIVERED');
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: extra.id } })).status).toBe('REFUNDED');
    expect((await toSource(orderId, 200)).status).toBe('COMPLETED');
    expect((await toWallet(orderId, 100)).status).toBe('COMPLETED');
    await expect(toWallet(orderId, 1)).rejects.toThrow(/cannot be refunded|already fully refunded/);
    expect(rzp.refundsOf(payment.gatewayPaymentId)).toMatchObject([{ amount: 20000 }]);
  });
});

describe('confirming from Razorpay entities', () => {
  const entity = (p: { gatewayPaymentId: string }, over: object = {}) => ({
    id: `rfnd_${uid()}`, payment_id: p.gatewayPaymentId, amount: 30000, currency: 'INR', status: 'processed', notes: [], receipt: null, acquirer_data: { arn: 'ARN1' }, ...over,
  });

  it('R13: shuffled and repeated events end the same and never move back', async () => {
    const orders = [['pending', 'processed', 'pending'], ['processed', 'pending', 'processed'], ['processed', 'failed', 'pending'], ['failed', 'processed', 'failed']];
    for (const states of orders) {
      const { orderId, payment } = await paid(A);
      const e = entity(payment);
      for (const status of states) await applyRazorpayRefundEntity(A.restaurantId, { ...e, status });
      expect(await refundsOf(orderId)).toMatchObject([{ status: 'COMPLETED', providerRef: e.id, providerData: { arn: 'ARN1', error: null } }]);
      expect(await orderStatus(orderId)).toBe('REFUNDED');
    }
  });

  it('a Dashboard refund is recorded once and does not complete an unrelated pending refund', async () => {
    const { orderId, payment } = await paid(A);
    rzp.fail('POST /payments/:id/refund', '500');
    const mine = await toSource(orderId, 100);
    const e = entity(payment, { amount: 5000 });
    await Promise.all([applyRazorpayRefundEntity(A.restaurantId, e), applyRazorpayRefundEntity(A.restaurantId, e)]);
    const rows = await refundsOf(orderId);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === mine.refundId)).toMatchObject({ status: 'PENDING', providerRef: null });
    await expect(toWallet(orderId, 200)).rejects.toThrow(/exceeds/);
  });

  it('R12: another owner cannot touch the payment, even a payment with no recorded owner', async () => {
    for (const owner of [A.restaurantId, null]) {
      const { orderId, payment } = await paid(A, 'DELIVERED', { owner });
      const e = entity(payment);
      await applyRazorpayRefundEntity(B.restaurantId, e);
      await applyRazorpayRefundEntity('platform', e);
      expect(await refundsOf(orderId)).toHaveLength(0);
    }
  });

  it('refund.failed marks FAILED and alerts once', async () => {
    const { orderId, payment } = await paid(A);
    const e = entity(payment, { status: 'failed' });
    await applyRazorpayRefundEntity(A.restaurantId, e);
    const first = emails.mock.calls.length;
    await applyRazorpayRefundEntity(A.restaurantId, e);
    expect(first).toBeGreaterThan(0);
    expect(emails.mock.calls.length).toBe(first);
    expect(await refundsOf(orderId)).toMatchObject([{ status: 'FAILED' }]);
  });
});

describe('R18: settlement follows the keys that collected the money', () => {
  it('own keys owe the commission, platform keys pay out, an unknown owner is held back and counted, PhonePe included', async () => {
    const s = await shop();
    const own = await paid(s, 'DELIVERED', { fee: 708, tax: 108 });
    const plat = await paid(s, 'DELIVERED', { owner: 'platform', fee: 708, tax: 108 });
    const unknown = await paid(s, 'DELIVERED', { owner: null });
    const phonepeUnknown = await paid(s, 'DELIVERED', { provider: 'phonepe', owner: null });
    const phonepeOwn = await paid(s, 'DELIVERED', { provider: 'phonepe' });
    const cod = await order(s, 'DELIVERED', 300, 'COD');
    await gatewayPayment(s, own.orderId, 300, { extra: true, owner: 'platform' }); // a duplicate changes nothing
    const rep = await buildSettlementReport(s.restaurantId, new Date(Date.now() - 86_400_000), new Date(Date.now() + 86_400_000));
    const line = (id: string) => rep.lines.find((l) => l.orderId === id)!;
    for (const o of [own, phonepeOwn]) {
      expect(line(o.orderId)).toMatchObject({ settlementMode: 'DIRECT_TO_MERCHANT', payout: -35.7, paymentFee: 0, collectedByMerchant: 300 }); // 30 + 5.40 GST + 0.30 TDS
      expect(line(o.orderId).commissionReceivable).toBe(line(o.orderId).netDeductions);
    }
    // 30 commission + 6 real fee + (5.40 + 1.08) GST + 0.30 TDS
    expect(line(plat.orderId)).toMatchObject({ settlementMode: 'PLATFORM_COLLECTED', paymentFee: 6, gstOnFee: 6.48, payout: 257.22, needsCheck: false });
    for (const o of [unknown, phonepeUnknown]) {
      expect(line(o.orderId)).toMatchObject({ payout: 0, needsCheck: true });
      expect(line(o.orderId).payoutHeld).toBeGreaterThan(0);
    }
    // Cash no rider ever carried is with the restaurant.
    expect(line(cod.id)).toMatchObject({ settlementMode: 'DIRECT_TO_MERCHANT', needsCheck: false, paymentFee: 0, payout: -35.7 });
    expect(rep.summary).toMatchObject({ needsCheckOrders: 2, directToMerchantOrders: 3, payoutHeld: line(unknown.orderId).payoutHeld + line(phonepeUnknown.orderId).payoutHeld });
    expect(rep.summary.netPayout).toBeCloseTo(257.22 - 3 * 35.7, 2);
  });
});

const dispute = (p: { gatewayPaymentId: string }, over: object = {}) => ({
  id: `disp_${uid()}`, payment_id: p.gatewayPaymentId, amount: 30000, currency: 'INR', amount_deducted: 0, reason_code: 'goods_not_received',
  respond_by: Math.floor(Date.now() / 1000) + 86_400, status: 'open', phase: 'chargeback', created_at: Math.floor(Date.now() / 1000), ...over,
});

describe('disputes and the daily run', () => {
  it('one alert per open dispute, retried when nobody was reached, final states stay final', async () => {
    const { orderId, payment } = await paid(A);
    const e = dispute(payment);
    const apply = (d: object) => (rzp.respond('GET /disputes/:id', d), applyRazorpayDisputeEntity(A.restaurantId, d));
    const row = () => prisma.razorpayDispute.findUniqueOrThrow({ where: { id: e.id } });
    emails.mockImplementation(async () => ({ ok: false }));
    await apply(e);
    expect((await row()).alertedAt).toBeNull();
    emails.mockClear();
    emails.mockImplementation(async () => ({ ok: true }));
    await Promise.all([apply(e), apply(e)]);
    const once = emails.mock.calls.length;
    expect(new Set(emails.mock.calls.map(([m]) => m.to)).size).toBe(once);
    expect(await row()).toMatchObject({ orderId, amountPaise: 30000, amountDeductedPaise: 0, status: 'open' });
    await apply({ ...e, status: 'under_review' });
    expect(emails.mock.calls.length).toBe(once);
    await apply(e); // action_required: a new deadline
    expect(emails.mock.calls.length).toBe(once * 2);
    await apply({ ...e, status: 'lost', amount_deducted: 30000 });
    await apply(e);
    expect(await row()).toMatchObject({ status: 'lost', amountDeductedPaise: 30000 });
    await applyRazorpayDisputeEntity(B.restaurantId, { ...e, status: 'won' });
    expect(await row()).toMatchObject({ status: 'lost', credentialOwnerId: A.restaurantId });
  });

  it('writes fee, tax, settlement id and UTR, mirrors settlements, and one bad owner does not stop the others', async () => {
    const broken = await shop();
    rzp.revokeKey(broken.keyId);
    const { payment } = await paid(A);
    const lostEvent = await paid(A);
    const now = Math.floor(Date.now() / 1000);
    const setl = `setl_${uid()}`;
    const missed = { id: `rfnd_${uid()}`, payment_id: lostEvent.payment.gatewayPaymentId, amount: 30000, status: 'processed', notes: [], receipt: null };
    const open = dispute(payment);
    rzp.respond('GET /settlements', { items: [{ id: setl, amount: 29292, fees: 708, tax: 108, status: 'processed', utr: 'UTR123', created_at: now }] });
    rzp.respond('GET /refunds/:id', missed);
    rzp.respond('GET /disputes', { items: [{ id: 'disp_bad' }, open] });
    rzp.respond('GET /settlements/recon/combined', {
      items: [
        // fee without GST: the withheld amount decides
        { entity_id: payment.gatewayPaymentId, type: 'payment', amount: 30000, credit: 29292, debit: 0, fee: 600, tax: 108, settled: true, settled_at: now, settlement_id: setl, settlement_utr: 'UTR123' },
        { entity_id: `pay_${uid()}`, type: 'payment', amount: 100, credit: 98, fee: 2, tax: 0, settlement_id: setl },
        { entity_id: missed.id, type: 'refund', payment_id: missed.payment_id, amount: 30000, debit: 30000, credit: 0 },
      ],
    });
    const { owners } = (await runRazorpayDaily()) as { owners: Record<string, any> };
    expect(owners[broken.restaurantId]).toMatchObject({ disputes: { error: expect.any(String) }, settlements: { error: expect.any(String) }, recon: { error: expect.any(String) } });
    expect(owners[A.restaurantId]).toMatchObject({ disputes: { read: 2, failed: 1 }, settlements: { read: 1, failed: 0 } });
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ gatewayFeePaise: 708, gatewayTaxPaise: 108, settlementId: setl, settlementUtr: 'UTR123' });
    expect(await prisma.razorpaySettlement.findUniqueOrThrow({ where: { id: setl } })).toMatchObject({ credentialOwnerId: A.restaurantId, amountPaise: 29292, utr: 'UTR123' });
    expect(await prisma.razorpayDispute.count({ where: { id: open.id } })).toBe(1);
    expect(await refundsOf(lostEvent.orderId)).toMatchObject([{ status: 'COMPLETED', providerRef: missed.id }]);
  });
});

describe('read routes', () => {
  const lists = ['payments', 'refunds', 'disputes', 'settlements'];
  const call = async (route: typeof adminList, list: string, query = '') => {
    const res = await route(new Request(`http://x/api?${query}`), { params: Promise.resolve({ list }) });
    return { status: res.status, body: (await res.json()) as { rows: any[]; nextCursor: string | null } };
  };
  const as = (s: Shop) => {
    who.session = { user: { id: s.ownerUserId, role: 'ADMIN' } };
    who.restaurantId = s.restaurantId;
  };
  let X: Shop;
  let Y: Shop;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    X = await shop();
    Y = await shop();
    for (const [k, s] of [['X', X], ['Y', Y]] as const) {
      const { orderId, payment } = await paid(s);
      ids[`${k}.payments`] = payment.id;
      ids[`${k}.refunds`] = (await toSource(orderId, 100)).refundId;
      ids[`${k}.disputes`] = `disp_${uid()}`;
      ids[`${k}.settlements`] = `setl_${uid()}`;
      await prisma.razorpayDispute.create({
        data: { id: ids[`${k}.disputes`], credentialOwnerId: s.restaurantId, gatewayPaymentId: payment.gatewayPaymentId, paymentId: payment.id, orderId, amountPaise: 100, phase: 'chargeback', status: 'open', respondBy: new Date(Date.now() + 86_400_000) },
      });
      await prisma.razorpaySettlement.create({ data: { id: ids[`${k}.settlements`], credentialOwnerId: s.restaurantId, amountPaise: 100, status: 'processed', gatewayCreatedAt: new Date() } });
    }
  });

  it.each(lists)('admin %s: only the active restaurant, whatever restaurantId or cursor says', async (list) => {
    as(X);
    const { status, body } = await call(adminList, list, `restaurantId=${Y.restaurantId}`);
    expect(status).toBe(200);
    expect(body.rows.map((r) => r.id)).toEqual([ids[`X.${list}`]]);
    expect(JSON.stringify(body)).not.toMatch(/providerData|configEncrypted/);
    const cursor = list === 'disputes' ? '0.0.disp_0' : ids[`Y.${list}`]; // a dispute cursor is a position, not a row
    const byCursor = await call(adminList, list, `cursor=${cursor}`);
    expect(byCursor.status).toBe(200);
    expect(byCursor.body.rows.some((r) => r.id === ids[`Y.${list}`])).toBe(false);
  });

  it('an outlet on someone else’s keys sees disputes on its own orders but not that account’s settlements', async () => {
    const { orderId, payment } = await paid(Y, 'DELIVERED', { owner: 'platform' });
    const id = `disp_${uid()}`;
    await prisma.razorpayDispute.create({ data: { id, credentialOwnerId: 'platform', gatewayPaymentId: payment.gatewayPaymentId, orderId, amountPaise: 1, phase: 'fraud', status: 'won' } });
    as(Y);
    expect((await call(adminList, 'disputes', 'status=won')).body.rows.map((r) => r.id)).toEqual([id]);
    as(X);
    expect((await call(adminList, 'disputes', 'status=won')).body.rows).toEqual([]);
  });

  it('attention counts are tenant bound', async () => {
    await prisma.paymentWebhookEvent.create({ data: { provider: 'razorpay', eventType: 'x', rawPayload: {}, restaurantId: Y.restaurantId, deadLetteredAt: new Date() } });
    as(X);
    expect(await (await adminAttention()).json()).toMatchObject({ openDisputes: 1, deadLetteredEvents: 0, extraCaptures: 0, nextDisputeDeadline: expect.any(String) });
    as(Y);
    expect(await (await adminAttention()).json()).toMatchObject({ openDisputes: 1, deadLetteredEvents: 1 });
  });

  it('the attention filters list exactly what the cards count, inside one restaurant for admins', async () => {
    const [mine, other] = [await shop(), await shop()];
    const seed = async (s: Shop, n: number) => {
      const want = { EXTRA: [] as string[], WRONG_AMOUNT: [] as string[], OWED: [] as string[] };
      const pay = async (data: object = {}) => {
        const o = await order(s, 'CANCELLED');
        return prisma.payment.create({ data: { orderId: o.id, method: 'RAZORPAY', amount: 300, providerName: 'razorpay', status: 'CAPTURED', ...data } });
      };
      const failed = (p: { id: string; orderId: string }) =>
        prisma.refund.create({ data: { orderId: p.orderId, paymentId: p.id, amount: 300, destination: 'ORIGINAL_PAYMENT', status: 'FAILED' } });
      for (let i = 0; i < n; i++) {
        want.EXTRA.push((await pay({ extraCapturedAt: new Date() })).id);
        want.WRONG_AMOUNT.push((await pay({ status: 'PENDING', errorMessage: `${NOT_ACCEPTED}wrong amount.` })).id);
        want.OWED.push((await failed(await pay())).id);
      }
      // Near misses: settled since, failed for another reason, plainly paid.
      await pay({ extraCapturedAt: new Date(), status: 'REFUNDED' });
      await failed(await pay({ status: 'REFUNDED' }));
      // Sent again since: pending or paid is not owed, and a second failure counts once.
      const again = (p: { id: string; orderId: string }, status: 'PENDING' | 'COMPLETED' | 'FAILED', amount = 300) =>
        prisma.refund.create({ data: { orderId: p.orderId, paymentId: p.id, amount, destination: 'ORIGINAL_PAYMENT', status, createdAt: new Date(Date.now() + 60_000) } });
      for (const status of ['PENDING', 'COMPLETED'] as const) {
        const p = await pay();
        await failed(p);
        await again(p, status);
      }
      const twice = await pay();
      await failed(twice);
      want.OWED.push((await again(twice, 'FAILED')).id);
      // A smaller refund since does not cover the one that failed.
      const part = await pay();
      want.OWED.push((await failed(part)).id);
      await again(part, 'COMPLETED', 100);
      await pay({ status: 'FAILED', errorMessage: 'Card declined' });
      return want;
    };
    const want = await seed(mine, 26); // more than one page
    const others = await seed(other, 1);
    const idsOf = async (route: typeof adminList, list: string, query: string) => {
      const out: string[] = [];
      for (let cursor: string | null = ''; cursor !== null; ) {
        const { body }: Awaited<ReturnType<typeof call>> = await call(route, list, `${query}&cursor=${cursor}`);
        out.push(...body.rows.map((r) => r.id));
        cursor = body.nextCursor;
      }
      return out.sort();
    };
    const kinds = [['EXTRA', 'payments', 'extraCaptures'], ['WRONG_AMOUNT', 'payments', 'amountMismatches'], ['OWED', 'refunds', 'failedRefunds']] as const;

    as(mine);
    const cards = await (await adminAttention()).json();
    for (const [filter, list, card] of kinds) {
      const rows = await idsOf(adminList, list, `status=${filter}&restaurantId=${other.restaurantId}`);
      expect(rows).toEqual([...want[filter]].sort());
      expect(cards[card]).toBe(rows.length);
    }
    who.session = { user: { id: mine.ownerUserId, role: 'SUPER_ADMIN' } };
    const all = await (await platformAttention(new Request('http://x/'))).json();
    for (const [filter, list, card] of kinds) {
      const rows = await idsOf(platformList, list, `status=${filter}`);
      expect(rows).toEqual(expect.arrayContaining([...want[filter], ...others[filter]]));
      expect(all[card]).toBe(rows.length);
    }
    for (const [list, status] of [['payments', 'OWED'], ['refunds', 'EXTRA'], ['payments', 'extra'], ['disputes', 'EXTRA'], ['settlements', 'WRONG_AMOUNT']]) {
      expect((await call(platformList, list!, `status=${status}`)).status).toBe(400);
    }
  });

  it('disputes: open ones by nearest deadline, then the rest newest first, stable across pages', async () => {
    const s = await shop();
    const at = (h: number) => new Date(Date.now() + h * 3_600_000);
    const add = (id: string, status: string, respondBy: Date | null, createdAt: Date) =>
      prisma.razorpayDispute.create({ data: { id: `disp_${id}${uid()}`, credentialOwnerId: s.restaurantId, gatewayPaymentId: 'pay_x', amountPaise: 1, phase: 'chargeback', status, respondBy, createdAt } });
    const noDeadline = await add('n', 'open', null, at(-1));
    const later = await add('l', 'open', at(48), at(-2));
    const urgent = await add('u', 'open', at(2), at(-900)); // oldest of all, and first
    const closed = [];
    for (let i = 0; i < 27; i++) closed.push(await add('c', i % 2 ? 'lost' : 'under_review', at(1), at(-10 - i)));
    const expected = [urgent, later, noDeadline, ...closed].map((d) => d.id);
    as(s);
    const first = (await call(adminList, 'disputes')).body;
    // Answered while the operator is paging: nothing on the next page may move.
    await prisma.razorpayDispute.update({ where: { id: first.rows[24].id }, data: { status: 'open' } });
    const second = (await call(adminList, 'disputes', `cursor=${first.nextCursor}`)).body;
    expect([...first.rows, ...second.rows].map((r) => r.id)).toEqual(expected);
    expect(second.nextCursor).toBeNull();
    expect((await call(adminList, 'disputes', 'cursor=junk')).status).toBe(400);
    const open = (await call(adminList, 'disputes', 'status=open')).body.rows.map((r) => r.id);
    expect(open.slice(-1)).toEqual([noDeadline.id]);
  });

  it('platform: super admin only, filter works, pages do not repeat or skip', async () => {
    as(X);
    for (const list of lists) expect((await platformList(new Request('http://x/'), { params: Promise.resolve({ list }) })).status).toBe(403);
    expect((await platformAttention(new Request('http://x/'))).status).toBe(403);
    expect((await recheckRefund(new Request('http://x/', { method: 'POST' }), { params: Promise.resolve({ id: ids['X.refunds'] }) })).status).toBe(403);
    who.session = { user: { id: X.ownerUserId, role: 'SUPER_ADMIN' } };
    expect((await call(platformList, 'payments', `restaurantId=${Y.restaurantId}`)).body.rows.map((r) => r.id)).toContain(ids['Y.payments']);
    expect((await call(platformList, 'payments', 'status=NOPE')).status).toBe(400);
    expect((await call(platformList, 'secrets')).status).toBe(404);

    await prisma.razorpayDispute.createMany({
      data: Array.from({ length: 30 }, () => ({ id: `disp_${uid()}`, credentialOwnerId: 'platform', gatewayPaymentId: 'pay_x', amountPaise: 1, phase: 'fraud', status: 'closed' })),
    });
    for (const [list, model] of [['disputes', prisma.razorpayDispute], ['payments', prisma.payment]] as const) {
      const seen: string[] = [];
      for (let cursor: string | null = ''; cursor !== null; ) {
        const { body }: Awaited<ReturnType<typeof call>> = await call(platformList, list, `cursor=${cursor}`);
        seen.push(...body.rows.map((r) => r.id));
        cursor = body.nextCursor;
      }
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.length).toBe(await (model as any).count(list === 'payments' ? { where: { providerName: 'razorpay' } } : undefined));
    }

    const res = await recheckRefund(new Request('http://x/', { method: 'POST' }), { params: Promise.resolve({ id: ids['X.refunds'] }) });
    expect(await res.json()).toEqual({ status: 'COMPLETED' });
    expect(await prisma.auditLog.count({ where: { action: 'razorpay.refund.recheck', entityId: ids['X.refunds'] } })).toBe(1);
  });
});

describe('rider payout', () => {
  it('is PAID only with a UTR', async () => {
    const user = await prisma.user.create({ data: { role: 'RIDER', email: `r-${uid()}@test.invalid` } });
    const rider = await prisma.riderProfile.create({ data: { userId: user.id } });
    const payout = await prisma.riderPayout.create({ data: { riderId: rider.id, amount: 100, reference: 'old note', method: 'UPI' } as never });
    who.session = { user: { id: user.id, role: 'SUPER_ADMIN' } };
    const patch = (body: object) => settlePayout(new Request('http://x/', { method: 'PATCH', body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id: payout.id }) });
    for (const reference of [undefined, '   ', 'paid by hand']) expect((await patch({ status: 'PAID', reference })).status).toBe(400);
    expect((await prisma.riderPayout.findUniqueOrThrow({ where: { id: payout.id } })).status).toBe('REQUESTED');
    expect((await patch({ status: 'PAID', reference: ' 412345678913 ' })).status).toBe(200);
    expect(await prisma.riderPayout.findUniqueOrThrow({ where: { id: payout.id } })).toMatchObject({ status: 'PAID', reference: '412345678913' });
  });
});
