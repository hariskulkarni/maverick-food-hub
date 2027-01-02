/** The live/test switch: new orders take the mode, open orders keep theirs, and no order ever meets the other keys. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.INTEGRATION_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64'); });
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: vi.fn(async () => ({ ok: true })) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));

import { POST as webhookRoute } from '@/app/api/payments/rzp/webhook/[credentialId]/route';
import { genOrderCode } from '@/lib/utils';
import { prisma } from '@/server/db';
import { checkoutGateway, paymentProvider, youpiEnabledForRestaurant } from '@/server/payments';
import { paymentMode, setPaymentMode } from '@/server/payments/mode';
import { startOnlinePayment } from '@/server/payments/online';
import { listRazorpayOwners, resolveRazorpayForPayment, saveRazorpayKeys } from '@/server/payments/razorpay-creds';
import { linkTextAccount, startRazorpayDoorPayment } from '@/server/payments/razorpay-link';
import { saveTestKeys } from '@/server/razorpay/test-mode';
import { uid } from './fixtures';
import { signedEvent, startFakeRazorpay, type FakeRazorpay } from './rzp-fake';

let rzp: FakeRazorpay;
let customerId = '';
const live = (id: string) => `rzp_live_${id}`;
const test = (id: string) => `rzp_test_${id}`;

async function shop(o: { parentId?: string; live?: boolean; test?: boolean } = {}) {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `pm-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `pm-${id}`, name: `PM ${id}`, status: 'ACTIVE', ownerUserId: owner.id, parentId: o.parentId } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `pmb-${id}`, line1: 'x', city: 'Guntur', postalCode: '522001' } });
  for (const keyId of [live(id), test(id)]) rzp.addKey(keyId, `s-${keyId}`);
  if (o.live !== false) await saveRazorpayKeys(r.id, { keyId: live(id), keySecret: `s-${live(id)}`, webhookSecret: 'hook-live' }, {});
  if (o.test !== false) await saveTestKeys(r.id, { keyId: test(id), keySecret: `s-${test(id)}`, webhookSecret: 'hook-test' });
  return { id: r.id, branchId: b.id, key: id };
}
const order = (branchId: string, isTest: boolean, paymentMethod: 'RAZORPAY' | 'COD' = 'RAZORPAY') =>
  prisma.order.create({
    data: { code: `PM-${uid()}`, isTest, branchId, customerId, subtotal: 300, total: 300, paymentMethod, status: paymentMethod === 'COD' ? 'RIDER_REACHED_CUSTOMER' : 'PAYMENT_PENDING' },
  });
const send = (credentialId: string, event: string, payload: Record<string, unknown>, secret: string) => {
  const { body, headers } = signedEvent(event, payload, secret);
  return webhookRoute(new Request('http://x', { method: 'POST', body, headers }), { params: Promise.resolve({ credentialId }) });
};
const statusOf = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;

beforeAll(async () => {
  rzp = await startFakeRazorpay();
  customerId = (await prisma.user.create({ data: { name: 'Asha', email: `pmc-${uid()}@test.invalid` } })).id;
});
beforeEach(() => prisma.siteContent.deleteMany({ where: { key: 'payment-mode' } }));
afterAll(async () => {
  await prisma.siteContent.deleteMany({ where: { key: 'payment-mode' } });
  await rzp.close();
});

describe('payment mode', () => {
  it('is live until someone switches it, and remembers the switch', async () => {
    expect(await paymentMode()).toBe('live');
    expect((await setPaymentMode('test', customerId)).before).toBe('live');
    expect(await paymentMode()).toBe('test');
    expect((await setPaymentMode('live', customerId)).before).toBe('test');
    expect(await paymentMode()).toBe('live');
    expect([genOrderCode(), genOrderCode(true)].map((c) => c.split('-')[0])).toEqual(['ORD', 'TEST']);
  });

  it('a checkout follows the order, not the switch', async () => {
    const s = await shop();
    const [real, trial] = [await order(s.branchId, false), await order(s.branchId, true)];
    for (const mode of ['test', 'live'] as const) {
      await setPaymentMode(mode, customerId);
      expect((await startOnlinePayment(real.id)).publicKey).toBe(live(s.key));
      expect((await startOnlinePayment(trial.id)).publicKey).toBe(test(s.key));
      expect((await paymentProvider(s.id)).gatewayKeyId).toBe(mode === 'test' ? test(s.key) : live(s.key));
    }
    expect(await prisma.payment.findFirstOrThrow({ where: { orderId: trial.id } })).toMatchObject({ credentialOwnerId: `test_${s.id}`, gatewayKeyId: test(s.key) });
  });

  it('the test webhook pays a test order, and cannot touch a real one', async () => {
    const s = await shop();
    const [real, trial] = [await order(s.branchId, false), await order(s.branchId, true)];
    const [a, b] = [await startOnlinePayment(real.id), await startOnlinePayment(trial.id)];
    expect((await send(`test_${s.id}`, 'payment.captured', { payment: rzp.pay(b.providerOrderId) }, 'hook-live')).status).toBe(400);
    const pay = rzp.pay(a.providerOrderId);
    await send(`test_${s.id}`, 'payment.captured', { payment: pay }, 'hook-test');
    expect(await statusOf(real.id)).toBe('PAYMENT_PENDING');
    await send(`test_${s.id}`, 'payment.captured', { payment: rzp.pay(b.providerOrderId) }, 'hook-test');
    expect(await statusOf(trial.id)).toBe('RECEIVED');
    const row = await prisma.payment.findFirstOrThrow({ where: { orderId: trial.id, status: 'CAPTURED' } });
    await setPaymentMode('live', customerId);
    expect((await resolveRazorpayForPayment(row))?.creds.keyId).toBe(test(s.key)); // refunds go back where the money came from
  });

  it('the payment page at the door follows the order', async () => {
    const s = await shop();
    const [real, trial] = [await order(s.branchId, false, 'COD'), await order(s.branchId, true, 'COD')];
    await setPaymentMode('test', customerId);
    await startRazorpayDoorPayment(real.id);
    await startRazorpayDoorPayment(trial.id);
    const keyOf = async (orderId: string) => (await prisma.payment.findFirstOrThrow({ where: { orderId } })).gatewayKeyId;
    expect([await keyOf(real.id), await keyOf(trial.id)]).toEqual([live(s.key), test(s.key)]);
  });

  it('no test keys means no online payment in test mode: live keys never stand in', async () => {
    const s = await shop({ test: false });
    await setPaymentMode('test', customerId);
    expect(await checkoutGateway(s.id)).toBeNull();
    expect(await youpiEnabledForRestaurant(s.id)).toBe(false);
    vi.stubEnv('NODE_ENV', 'production');
    await expect(paymentProvider(s.id)).rejects.toThrow();
    vi.unstubAllEnvs();
    expect(await checkoutGateway(s.id, false)).toBe('RAZORPAY');
  });

  it('a branch of the group uses the test keys of its parent; Razorpay texts only real links', async () => {
    const parent = await shop();
    const child = await shop({ parentId: parent.id, live: false, test: false });
    await setPaymentMode('test', customerId);
    expect((await paymentProvider(child.id)).gatewayKeyId).toBe(test(parent.key));
    expect(await linkTextAccount(parent.id)).toBeNull();
    expect((await linkTextAccount(parent.id, false))?.creds.keyId).toBe(live(parent.key));
    expect((await listRazorpayOwners()).some((o) => o.creds.keyId.startsWith('rzp_test_') && o.ownerId.startsWith('test_'))).toBe(false);
  });
});
