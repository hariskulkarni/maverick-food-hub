/** Real-PostgreSQL proof that an order placed in payment test mode is worth nothing: not to the restaurant, Flavrly or the rider. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AssignmentStatus, OrderStatus, PaymentStatus } from '@prisma/client';

const h = vi.hoisted(() => ({ session: null as any, emails: 0, pushes: 0 }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => h.session }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => h.session, requireCapabilityApi: async () => h.session }));
vi.mock('@/server/notifications', () => ({ notify: { sms: async () => ({}), email: async () => void h.emails++, whatsapp: async () => ({}) } }));
vi.mock('@/server/safety/staff-alert', async (real) => ({ ...(await real<object>()), pushToPlatformOps: async () => { h.pushes++; return 1; } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: async () => {} }));
vi.mock('@/server/reviews/feedback-request', () => ({ requestFeedbackOnDelivered: async () => {} }));
vi.mock('@/server/rider-push', () => ({ sendOrderLostPush: async () => {}, notifyRidersOfNewOrder: async () => {}, sendBatchInvitationPush: async () => {}, sendAssignmentPush: async () => {} }));
vi.mock('@/server/realtime', () => ({ publish: () => {} }));

import { groupKpis, groupPaymentMixToday } from '@/app/admin/reports/_group-metrics';
import { GET as platformSales } from '@/app/api/platform/reports/restaurant-sales/route';
import { GET as platformRiderPay } from '@/app/api/platform/reports/rider-earnings/route';
import { GET as riderCash } from '@/app/api/rider/cod/route';
import { GET as earnings } from '@/app/api/rider/earnings/route';
import { GET as statement } from '@/app/api/rider/reports/statement/route';
import { dashboardKpis, riderPerformance, salesSeries } from '@/server/analytics';
import { prisma } from '@/server/db';
import { ordersCsvStream } from '@/server/exports';
import { stuckOrders } from '@/server/observability/q-business';
import { transitionOrder } from '@/server/orders';
import { platformKpis } from '@/server/platform-analytics';
import { razorpayAttention } from '@/server/razorpay/read';
import { alertOperators } from '@/server/razorpay/shared';
import { assignRider } from '@/server/rider-allocator';
import { codCashInHand, codLimitAllows } from '@/server/rider-cod';
import { checkRiderEligibility } from '@/server/rider-eligibility';
import { applyIncentivesForDelivery, computeAvailableBalance, countDeliveriesSince } from '@/server/rider-payments';
import { buildSettlementReport } from '@/server/settlement';
import { approveAllKyc, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

const TOTAL = 300;
const since = new Date(Date.now() - 3_600_000);
const soon = () => new Date(Date.now() + 60_000);
const get = () => new Request('http://t/x?format=csv') as any;
let shop: Awaited<ReturnType<typeof makeRestaurant>>;
let rider: Awaited<ReturnType<typeof makeRider>>;
let before: Awaited<ReturnType<typeof platformKpis>>;
let incentiveId = '';

async function newOrder(isTest: boolean, paymentMethod: 'RAZORPAY' | 'COD', status: OrderStatus = OrderStatus.READY) {
  const { order } = await makeOrder(shop.branch.id, { paymentMethod, total: TOTAL, status });
  if (paymentMethod === 'RAZORPAY') {
    await prisma.payment.create({
      data: { orderId: order.id, method: 'RAZORPAY', status: PaymentStatus.CAPTURED, amount: TOTAL, currency: 'INR', providerName: 'razorpay', credentialOwnerId: isTest ? `test_${shop.restaurant.id}` : 'PLATFORM' },
    });
  }
  return prisma.order.update({ where: { id: order.id }, data: { isTest, code: isTest ? `TEST-${order.code}` : order.code } });
}
async function deliver(isTest: boolean, paymentMethod: 'RAZORPAY' | 'COD') {
  const order = await newOrder(isTest, paymentMethod);
  await assignRider(order.id, rider.profile.id);
  await prisma.riderAssignment.update({ where: { orderId: order.id }, data: { status: AssignmentStatus.PICKED_UP, pickedUpAt: new Date() } });
  await prisma.order.update({ where: { id: order.id }, data: { status: OrderStatus.OUT_FOR_DELIVERY } });
  await transitionOrder(order.id, OrderStatus.DELIVERED);
  return order;
}

beforeAll(async () => {
  h.session = { user: { id: 'admin', role: 'SUPER_ADMIN' } };
  await prisma.riderIncentive.updateMany({ data: { isActive: false } });
  await prisma.deliveryPayoutRule.deleteMany();
  // 400 a trip and 100 more on the third trip of the day: two real trips must never reach it.
  await prisma.deliveryPayoutRule.create({ data: { name: 'Money test', baseAmount: 400, perKmAmount: 0, lunchPeakBonus: 0, dinnerPeakBonus: 0, dailyTripBonusThreshold: 3, dailyTripBonusAmount: 100, effectiveFrom: since } });
  incentiveId = (await prisma.riderIncentive.create({ data: { title: 'Three today', period: 'DAILY', targetDeliveries: 3, bonusAmount: 60 } })).id;
  shop = await makeRestaurant();
  rider = await makeRider();
  await approveAllKyc(rider.profile.id);
  await prisma.riderProfile.update({ where: { id: rider.profile.id }, data: { branchId: shop.branch.id } });
  before = await platformKpis();
  for (const method of ['RAZORPAY', 'COD'] as const) for (const isTest of [true, false]) await deliver(isTest, method);
});
afterAll(async () => {
  await prisma.deliveryPayoutRule.deleteMany(); // other files expect no rule
  await prisma.riderIncentive.deleteMany({ where: { id: incentiveId } });
});

describe('one real and one test order, online and cash, all delivered', () => {
  it('the restaurant: settlement, dashboard, reports and export hold the two real orders', async () => {
    const s = await buildSettlementReport(shop.restaurant.id, since, soon());
    expect([s.summary.totalOrders, s.summary.netOrderValue, s.lines.some((l) => l.code.startsWith('TEST-'))]).toEqual([2, 2 * TOTAL, false]);
    for (const k of [await dashboardKpis(shop.branch.id), await groupKpis([shop.branch.id])]) expect([k.todayOrders, k.todayRevenue]).toEqual([2, 2 * TOTAL]);
    expect(JSON.stringify(await salesSeries(shop.branch.id, 1))).toContain(String(2 * TOTAL));
    expect((await groupPaymentMixToday([shop.branch.id])).length).toBe(2);
    expect(JSON.stringify(await groupPaymentMixToday([shop.branch.id]))).not.toContain(String(2 * TOTAL));
    expect((await riderPerformance(shop.branch.id)).map((r) => r.completed)).toEqual([2]);
    const csv = await new Response(ordersCsvStream([shop.branch.id], { from: since, to: soon() })).text();
    expect([csv.match(/ORD-/g)?.length, csv.includes('TEST-')]).toEqual([2, false]);
  });

  it('Flavrly: headline figures and report downloads', async () => {
    const now = await platformKpis();
    expect([now.orders30 - before.orders30, now.gmv30 - before.gmv30, now.todayOrders - before.todayOrders]).toEqual([2, 2 * TOTAL, 2]);
    await prisma.restaurant.update({ where: { id: shop.restaurant.id }, data: { name: shop.restaurant.slug } });
    expect((await (await platformSales(get())).text()).split('\n').find((l) => l.includes(shop.restaurant.slug))).toContain(`${2 * TOTAL}.00`);
    await prisma.user.update({ where: { id: rider.user.id }, data: { name: rider.profile.id } });
    expect((await (await platformRiderPay(get())).text()).split('\n').find((l) => l.includes(rider.profile.id))).toContain('800.00');
  });

  it('the rider: a test trip is listed at 0 and is no pay, no target progress and no cash owed', async () => {
    const rows = await prisma.riderAssignment.findMany({ where: { riderId: rider.profile.id }, include: { order: { select: { isTest: true } } } });
    expect(rows.map((r) => [r.order.isTest, r.status, Number(r.earningsAmt)]).sort()).toEqual([[false, 'DELIVERED', 400], [false, 'DELIVERED', 400], [true, 'DELIVERED', 0], [true, 'DELIVERED', 0]]);
    const profile = await prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.profile.id } });
    expect([Number(profile.totalEarnings), profile.totalDeliveries]).toEqual([800, 2]); // the second decides the level
    expect(await countDeliveriesSince(rider.profile.id, since)).toBe(2);
    expect((await applyIncentivesForDelivery(rider.profile.id)).filter((i) => i.bonusCredited > 0)).toEqual([]);
    expect(await codCashInHand(prisma, rider.profile.id)).toBe(TOTAL);
    expect(await computeAvailableBalance(rider.profile.id)).toBe(800 - TOTAL);

    h.session = { user: { id: rider.user.id, role: 'RIDER' } };
    const e = await (await earnings()).json();
    expect([e.today, e.week]).toEqual([{ earnings: 800, deliveries: 2 }, { earnings: 800, deliveries: 2 }]);
    expect(e.recent.filter((r: any) => r.orderCode.startsWith('TEST-')).map((r: any) => r.earnings)).toEqual([0, 0]);
    expect((await (await riderCash()).json()).cashInHand).toBe(TOTAL);
    expect(await (await statement(get())).text()).not.toContain('TEST-');
  });

  it('a cancelled test trip pays nothing either', async () => {
    const order = await newOrder(true, 'COD');
    await assignRider(order.id, rider.profile.id);
    await prisma.riderAssignment.update({ where: { orderId: order.id }, data: { status: AssignmentStatus.PICKED_UP, pickedUpAt: new Date() } });
    await prisma.order.update({ where: { id: order.id }, data: { status: OrderStatus.OUT_FOR_DELIVERY } });
    await transitionOrder(order.id, OrderStatus.CANCELLED_BY_ADMIN);
    expect(await computeAvailableBalance(rider.profile.id)).toBe(800 - TOTAL);
  });

  it('the cash limit counts real cash only, and never stops a test order', async () => {
    const limit = (await codLimitAllows(prisma, rider.profile.id, 1)).limit;
    expect(await codLimitAllows(prisma, rider.profile.id, limit)).toMatchObject({ ok: false, outstanding: TOTAL });
    const load = async (isTest: boolean) => {
      const o = await newOrder(isTest, 'COD');
      await prisma.order.update({ where: { id: o.id }, data: { total: limit } });
      const full = await prisma.order.findUniqueOrThrow({ where: { id: o.id }, include: { branch: { include: { restaurant: true } }, customer: { select: { isTestAccount: true } } } });
      return checkRiderEligibility(rider.profile.id, full, { requireOnline: true });
    };
    expect(await load(false)).toMatchObject({ ok: false, code: 'cod_limit' });
    expect(await load(true)).toEqual({ ok: true });
  });

  it('nobody is alerted about test money', async () => {
    const count = async () => (await stuckOrders()).find((s) => s.key === 'PAYMENT_PENDING')!.count;
    const start = await count();
    for (const isTest of [true, false]) {
      const o = await newOrder(isTest, 'RAZORPAY', OrderStatus.PAYMENT_PENDING);
      await prisma.order.update({ where: { id: o.id }, data: { placedAt: new Date(Date.now() - 86_400_000) } });
      await prisma.payment.updateMany({ where: { orderId: o.id }, data: { extraCapturedAt: new Date() } });
    }
    expect((await count()) - start).toBe(1);
    expect((await razorpayAttention(shop.restaurant.id)).extraCaptures).toBe(1);
    await razorpayAttention(null);

    const alert = (ownerId: string) => alertOperators({ ownerId, kind: 'test.kind', entityId: ownerId, subject: 't', body: 'b' });
    h.emails = h.pushes = 0;
    expect(await alert(`test_${shop.restaurant.id}`)).toBe(true);
    expect([h.emails, h.pushes]).toEqual([0, 0]);
    await alert(shop.restaurant.id);
    expect(h.pushes).toBe(1);
  });
});
