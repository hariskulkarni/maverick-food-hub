/** A restaurant cancels a paid order: the customer gets everything back once, whatever fails or happens at the same time. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  return { emails: vi.fn(async (_: { subject: string }) => ({ ok: true })) };
});
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: h.emails } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));

import { refundAfterRestaurantCancel } from '@/server/cancel-refund';
import { prisma } from '@/server/db';
import { runRazorpaySweep } from '@/server/jobs/razorpay-sweep';
import { transitionOrder } from '@/server/orders';
import { razorpayOwnerById, saveRazorpayKeys } from '@/server/payments/razorpay-creds';
import { razorpayRequest } from '@/server/payments/razorpay-api';
import { refundOrder } from '@/server/refunds';
import { uid } from './fixtures';
import { startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

let rzp: FakeRazorpay;
let shop: { id: string; branchId: string; keyId: string };
const REFUND = 'POST /payments/:id/refund';

/** ₹250 online, plus ₹50 wallet and 20 points already taken at checkout. */
async function paid(o: { provider?: string | null; status?: string } = {}) {
  const customer = await prisma.user.create({ data: { role: 'CUSTOMER', phone: `+91${Date.now()}${Math.floor(Math.random() * 1e4)}` } });
  await prisma.wallet.create({ data: { userId: customer.id, balance: 0 } });
  await prisma.loyaltyAccount.create({ data: { userId: customer.id, pointsBalance: 0, lifetimeRedeem: 20 } });
  const order = await prisma.order.create({
    data: { code: `CR-${uid()}`, branchId: shop.branchId, customerId: customer.id, subtotal: 320, total: 250, walletApplied: 50, loyaltyApplied: 20, paymentMethod: 'RAZORPAY', status: (o.status ?? 'ACCEPTED') as never },
  });
  await prisma.orderStatusEvent.create({ data: { orderId: order.id, status: 'RECEIVED' } });
  const provider = o.provider === undefined ? 'razorpay' : o.provider;
  let gatewayPaymentId: string | null = null;
  let providerRef: string | null = null;
  if (provider === 'razorpay') {
    const go = await razorpayRequest<{ id: string }>((await razorpayOwnerById(shop.id))!.creds, 'POST', '/orders', { body: { amount: 25000, currency: 'INR', receipt: uid() } });
    providerRef = go.id;
    gatewayPaymentId = rzp.pay(go.id).id;
  }
  await prisma.payment.create({
    data: { orderId: order.id, method: 'RAZORPAY', amount: 250, status: 'CAPTURED', providerName: provider, providerRef, gatewayPaymentId, gatewayKeyId: shop.keyId, credentialOwnerId: shop.id },
  });
  return { id: order.id, customerId: customer.id, pay: gatewayPaymentId! };
}
const cancel = (id: string) => transitionOrder(id, 'CANCELLED_BY_RESTAURANT');
const state = async (o: { id: string; customerId: string }) => ({
  status: (await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status as string,
  wallet: Number((await prisma.wallet.findUniqueOrThrow({ where: { userId: o.customerId } })).balance),
  points: (await prisma.loyaltyAccount.findUniqueOrThrow({ where: { userId: o.customerId } })).pointsBalance,
});
const refunds = (orderId: string) => prisma.refund.findMany({ where: { orderId } });
const sentBack = (o: { pay: string }) => rzp.refundsOf(o.pay).reduce((n, r) => n + r.amount, 0);
const sweepLater = async (id: string) => {
  await prisma.order.update({ where: { id }, data: { cancelledAt: new Date(Date.now() - 5 * 60_000) } });
  await runRazorpaySweep();
};

beforeAll(async () => {
  rzp = await startFakeRazorpay();
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `cr-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `cr-${id}`, name: `CR ${id}`, ownerUserId: owner.id } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `crb-${id}`, line1: 'x', city: 'Pune', postalCode: '411001' } });
  shop = { id: r.id, branchId: b.id, keyId: `rzp_test_${id}` };
  rzp.addKey(shop.keyId, 's');
  await saveRazorpayKeys(r.id, { keyId: shop.keyId, keySecret: 's', webhookSecret: 'w' }, {});
});
beforeEach(() => {
  rzp.recover();
  rzp.refundsSettleAs('processed');
  h.emails.mockClear();
});
afterAll(async () => { await rzp.close(); await prisma.$disconnect(); });

describe('restaurant cancels a paid order', () => {
  it('returns the payment, wallet money and points once, however often it runs', async () => {
    const o = await paid();
    await cancel(o.id);
    expect(await Promise.all([1, 2, 3].map(() => refundAfterRestaurantCancel(o.id)))).toContain('STARTED');
    await refundAfterRestaurantCancel(o.id);
    // Before the job: it also reports on what other test files left behind.
    expect(h.emails).not.toHaveBeenCalled();
    await sweepLater(o.id);
    expect(sentBack(o)).toBe(25000);
    expect(await refunds(o.id)).toMatchObject([{ status: 'COMPLETED', destination: 'ORIGINAL_PAYMENT' }]);
    expect(await state(o)).toEqual({ status: 'REFUNDED', wallet: 50, points: 20 });
  });

  it('a super admin refunding at the same moment never pays the customer twice', async () => {
    for (const destination of ['WALLET', 'ORIGINAL_PAYMENT'] as const) {
      const o = await paid();
      await cancel(o.id);
      await Promise.allSettled([refundOrder({ orderId: o.id, amount: 250, destination }), refundAfterRestaurantCancel(o.id)]);
      const { wallet } = await state(o);
      expect(sentBack(o) + wallet * 100).toBeLessThanOrEqual(30000);
      expect(sentBack(o) + wallet * 100).toBeGreaterThanOrEqual(25000);
    }
  });

  it('leaves the order alone when a person already refunded part of it', async () => {
    const o = await paid();
    await cancel(o.id);
    await refundOrder({ orderId: o.id, amount: 100, destination: 'WALLET' });
    await refundAfterRestaurantCancel(o.id);
    expect(sentBack(o)).toBe(0);
    expect((await state(o)).wallet).toBe(100);
  });

  it('a crash before the refund is finished by the minute job', async () => {
    const o = await paid();
    await cancel(o.id);
    await sweepLater(o.id);
    expect(sentBack(o)).toBe(25000);
    expect((await state(o)).status).toBe('REFUNDED');
  });

  it('the job also finishes a support cancellation, before and after it was queued for review', async () => {
    for (const queued of [false, true]) {
      const o = await paid();
      await transitionOrder(o.id, 'CANCELLED_BY_ADMIN');
      if (queued) await transitionOrder(o.id, 'REFUND_PENDING');
      await sweepLater(o.id);
      expect(sentBack(o)).toBe(25000);
    }
  });

  it('an unanswered refund stays on its way; a refused one waits for a person, who can send it', async () => {
    const lost = await paid();
    rzp.fail(REFUND, 'accept-then-drop');
    await cancel(lost.id);
    expect(await refundAfterRestaurantCancel(lost.id)).toBe('STARTED');
    expect(await refunds(lost.id)).toMatchObject([{ status: 'PENDING' }]);

    const refused = await paid();
    rzp.recover();
    rzp.refundsSettleAs('failed');
    await cancel(refused.id);
    expect(await refundAfterRestaurantCancel(refused.id)).toBe('REVIEW');
    expect((await state(refused)).status).toBe('REFUND_PENDING');
    expect(h.emails).toHaveBeenCalled();
    await sweepLater(refused.id);
    expect(await refunds(refused.id)).toHaveLength(1);
  });

  it('mock gateway is refunded, cash and Flavrly PG wait for a person, unpaid orders need nothing', async () => {
    const mock = await paid({ provider: 'mock' });
    await cancel(mock.id);
    expect(await refundAfterRestaurantCancel(mock.id)).toBe('STARTED');
    expect(await state(mock)).toEqual({ status: 'REFUNDED', wallet: 50, points: 20 });
    for (const provider of ['youpi', null]) {
      const o = await paid({ provider });
      await cancel(o.id);
      expect(await refundAfterRestaurantCancel(o.id)).toBe('REVIEW');
      expect(await refunds(o.id)).toEqual([]);
    }
    const unpaid = await paid();
    await prisma.payment.updateMany({ where: { orderId: unpaid.id }, data: { status: 'FAILED' } });
    await cancel(unpaid.id);
    expect(await refundAfterRestaurantCancel(unpaid.id)).toBe('NONE');
  });
});
