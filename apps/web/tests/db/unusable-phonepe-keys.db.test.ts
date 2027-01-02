/** Broken PhonePe keys must not send an outlet's money to another account, and a failed delivery that cannot be queued for refund must reach a person. */
import { afterEach, expect, it, vi } from 'vitest';
import { AssignmentStatus, OrderStatus, PaymentMethod, PaymentStatus } from '@prisma/client';

process.env.NEXTAUTH_SECRET ||= 'ci-only-not-a-secret';
const h = vi.hoisted(() => ({ session: null as any, blockRefundQueue: false, alert: vi.fn(async (_: any) => true) }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => h.session, riderForbidden: () => new Response('Forbidden', { status: 403 }) }));
vi.mock('@/server/razorpay/shared', async (original) => ({ ...(await original<object>()), alertOperators: h.alert }));
vi.mock('@/server/orders', async (original) => {
  const real = await original<typeof import('@/server/orders')>();
  return {
    ...real,
    transitionOrder: async (...a: Parameters<typeof real.transitionOrder>) => {
      if (h.blockRefundQueue && a[1] === 'REFUND_PENDING') throw new real.OrderTransitionError('blocked');
      return real.transitionOrder(...a);
    }
  };
});

import { prisma } from '@/server/db';
import { getConfigInherited, saveConfig } from '@/server/integrations';
import { resolveGatewayKey } from '@/server/payments';
import { resolvePhonePeConfig } from '@/server/payments/phonepe';
import { POST as fail } from '@/app/api/rider/assignments/[id]/fail/route';
import { makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

const keys = (clientId: string) => ({ clientId, clientSecret: 's', clientVersion: '1', env: 'SANDBOX' });
const razorpay = (id: string) => saveConfig(id, 'RAZORPAY', { keyId: `rzp_test_${id.slice(-8)}`, keySecret: 's', webhookSecret: 'w' });

async function group() {
  const { restaurant: parent } = await makeRestaurant();
  const { restaurant: child } = await makeRestaurant();
  await prisma.restaurant.update({ where: { id: child.id }, data: { parentId: parent.id } });
  return { parent, child };
}
/** Connected keys nobody can decrypt, as after a lost encryption key. */
const broken = (restaurantId: string) =>
  prisma.integrationCredential.create({ data: { restaurantId, provider: 'PHONEPE', status: 'CONNECTED', configEncrypted: 'garbage' } });

afterEach(() => vi.unstubAllEnvs());

it('an outlet without PhonePe keys, or with keys that failed their test, uses the parent’s as before', async () => {
  const { parent, child } = await group();
  await saveConfig(parent.id, 'PHONEPE', keys('PARENT'));
  expect(await resolvePhonePeConfig(child.id)).toMatchObject({ clientId: 'PARENT' });
  await saveConfig(child.id, 'PHONEPE', keys('CHILD'), { status: 'FAILED' });
  expect(await resolvePhonePeConfig(child.id)).toMatchObject({ clientId: 'PARENT' });
});

it('an outlet whose own PhonePe keys cannot be read takes no online payment on another account', async () => {
  const { parent, child } = await group();
  await saveConfig(parent.id, 'PHONEPE', keys('PARENT'));
  await broken(child.id);
  vi.stubEnv('PAYMENT_PROVIDER', 'phonepe');
  vi.stubEnv('PHONEPE_CLIENT_ID', 'PLATFORM');
  vi.stubEnv('PHONEPE_CLIENT_SECRET', 's');
  await expect(getConfigInherited(child.id, 'PHONEPE')).rejects.toThrow(/cannot be used/);
  expect(await resolvePhonePeConfig(child.id)).toBeNull();
  expect(await resolveGatewayKey(child.id, false)).toBeNull();
  expect(await resolveGatewayKey(parent.id, false)).toBe('PHONEPE');

  await razorpay(parent.id);
  expect(await resolveGatewayKey(child.id, false)).toBeNull(); // nor the parent's Razorpay
  await razorpay(child.id);
  expect(await resolveGatewayKey(child.id, false)).toBe('RAZORPAY'); // its own account
});

it('a parent’s broken PhonePe keys do not stop the Razorpay account of the same parent', async () => {
  const { parent, child } = await group();
  await broken(parent.id);
  await razorpay(parent.id);
  expect(await resolveGatewayKey(child.id, false)).toBe('RAZORPAY');
});

it('a paid order that failed after pickup is queued for refund, or the operators are told', async () => {
  const { branch } = await makeRestaurant();
  const { user, profile } = await makeRider();
  h.session = { user: { id: user.id, role: 'RIDER' } };
  for (const blocked of [false, true]) {
    h.blockRefundQueue = blocked;
    const { order } = await makeOrder(branch.id, { status: OrderStatus.OUT_FOR_DELIVERY, paymentMethod: PaymentMethod.RAZORPAY });
    await prisma.payment.create({ data: { orderId: order.id, method: PaymentMethod.RAZORPAY, status: PaymentStatus.CAPTURED, amount: order.total, providerName: 'razorpay', credentialOwnerId: branch.restaurantId } });
    const trip = await makeAssignment({ orderId: order.id, riderId: profile.id, status: AssignmentStatus.PICKED_UP, pickedUpAt: new Date() });
    const res = await fail(new Request('http://t/x', { method: 'POST', body: JSON.stringify({ reason: 'CUSTOMER_UNREACHABLE' }) }) as any, { params: Promise.resolve({ id: trip.id }) });
    expect(await res.json()).toEqual({ ok: true, outcome: 'failed' });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(blocked ? 'DELIVERY_FAILED' : 'REFUND_PENDING');
    if (blocked) expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({ ownerId: branch.restaurantId, entityId: order.id, body: expect.stringContaining(order.code) }));
    else expect(h.alert).not.toHaveBeenCalled();
  }
});
