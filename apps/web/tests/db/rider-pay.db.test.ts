/** Real-PostgreSQL proof of the pay rule's delivery extras, cancellation pay and schedule, and of rider breaks and preferences. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssignmentStatus, OrderStatus } from '@prisma/client';

let session: any = null;
let rain = false;
const pushed: string[][] = [];
vi.mock('@/server/rider-auth', () => ({ auth: async () => session }));
vi.mock('@/server/auth', () => ({ auth: async () => session }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => session }));
vi.mock('@/server/notifications', () => ({ notify: { sms: async () => ({}), email: async () => ({}), whatsapp: async () => ({}) } }));
vi.mock('@/server/notify-templates', () => ({ sendDeliveryOtpSms: async () => {} }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: async () => {} }));
vi.mock('@/server/reviews/feedback-request', () => ({ requestFeedbackOnDelivered: async () => {} }));
vi.mock('@/server/rider-push', () => ({ sendOrderLostPush: async () => {}, sendStaffMessagePush: async () => {}, notifyRidersOfNewOrder: async () => {}, sendBatchInvitationPush: async () => {}, sendAssignmentPush: async (...a: any[]) => void pushed.push(a as any) }));
vi.mock('@/server/realtime', () => ({ publish: () => {} }));
vi.mock('@/server/platform-settings', () => ({
  getRiderKycGate: async () => false,
  getRiderMaxActiveOrders: async () => 3,
  getRiderEarningsGoals: async () => ({ daily: 1500, weekly: 9000 }),
  getRiderRainMode: async () => rain,
}));

import { prisma } from '@/server/db';
import { transitionOrder } from '@/server/orders';
import { computeBasePayout, getEffectivePayoutRule } from '@/server/payouts';
import { POST as publishRule } from '@/app/api/platform/payouts/route';
import { GET as earnings } from '@/app/api/rider/earnings/route';
import { GET as statement } from '@/app/api/rider/reports/statement/route';
import { GET as pool } from '@/app/api/rider/pool/route';
import { POST as claim } from '@/app/api/rider/pool/[orderId]/claim/route';
import { assignRider, autoAssign, suggestRiders } from '@/server/rider-allocator';
import { targetRidersForNewOrder } from '@/server/rider-sourcing';
import { saveRiderPreferences } from '@/server/rider-preferences';
import { makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

const MIN = 60_000;
const ago = (min: number) => new Date(Date.now() - min * MIN);
const post = (body: unknown) => new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as any;
const publish = async (body: Record<string, unknown>) => publishRule(post({ name: 'Rule', baseAmount: 40, perKmAmount: 5, ...body }));
const earned = async (id: string) => Number((await prisma.riderProfile.findUniqueOrThrow({ where: { id } })).totalEarnings);
const asRider = (userId: string) => (session = { user: { id: userId, role: 'RIDER' } });

async function onTheRoad(riderId: string, status: AssignmentStatus = AssignmentStatus.PICKED_UP, orderStatus: OrderStatus = OrderStatus.OUT_FOR_DELIVERY) {
  const { branch } = await makeRestaurant();
  const { order } = await makeOrder(branch.id, { status: orderStatus });
  await prisma.riderArrival.create({ data: { orderId: order.id, phase: 'pickup', at: ago(45) } });
  await makeAssignment({ orderId: order.id, riderId, status, assignedAt: ago(60), pickedUpAt: status === 'PICKED_UP' ? ago(20) : null, baseEarningsAmt: 40, earningsAmt: 50, bonusAmt: 10 });
  return order;
}

afterAll(async () => void (await prisma.deliveryPayoutRule.deleteMany())); // other files expect no rule

beforeEach(async () => {
  session = { user: { id: 'admin', role: 'SUPER_ADMIN' } };
  rain = false;
  pushed.length = 0;
  await prisma.riderProfile.updateMany({ data: { isOnline: false } }); // riders of earlier tests stay out of the way
  await prisma.deliveryPayoutRule.deleteMany();
  await prisma.deliveryPayoutRule.create({
    data: { name: 'Base', baseAmount: 40, perKmAmount: 5, lunchPeakBonus: 0, dinnerPeakBonus: 0, perMinuteAmount: 1, waitTimeStartMin: 10, waitTimePerMin: 1, dailyTripBonusThreshold: 2, dailyTripBonusAmount: 100, effectiveFrom: ago(600) },
  });
});

describe('pay added when a trip ends', () => {
  it('adds waiting (25 min, 10 free), the ride (20 min) and the milestone, once, under two deliveries at the same moment', async () => {
    const { user, profile } = await makeRider();
    const orders = [await onTheRoad(profile.id), await onTheRoad(profile.id)];
    await Promise.all(orders.map((o) => transitionOrder(o.id, OrderStatus.DELIVERED)));
    expect(await earned(profile.id)).toBe(2 * (50 + 15 + 20) + 100);
    const rows = await prisma.riderAssignment.findMany({ where: { riderId: profile.id } });
    expect(rows.map((r) => Number(r.earningsAmt)).sort((a, b) => a - b)).toEqual([85, 185]);
    asRider(user.id);
    const e = await (await earnings()).json();
    expect([e.today.deliveries, e.lifetime.totalEarnings]).toEqual([2, 270]);
  });

  it('pays the share of the base when the order is cancelled after pickup, and shows it', async () => {
    const { user, profile } = await makeRider();
    const order = await onTheRoad(profile.id);
    await transitionOrder(order.id, OrderStatus.CANCELLED_BY_ADMIN);
    expect(await earned(profile.id)).toBe(20);
    asRider(user.id);
    const e = await (await earnings()).json();
    expect([e.today.earnings, e.today.deliveries, e.recent[0].earnings, e.recent[0].orderCode]).toEqual([20, 0, 20, `${order.code} (cancelled)`]);
    expect(await (await statement(new Request('http://t/x?format=csv') as any)).text()).toContain(`${order.code} (cancelled)`);
  });

  it('pays nothing for a cancellation before pickup or a failed delivery', async () => {
    const { profile } = await makeRider();
    const before = await onTheRoad(profile.id, AssignmentStatus.ACCEPTED, OrderStatus.READY);
    await transitionOrder(before.id, OrderStatus.CANCELLED_BY_ADMIN);
    const failed = await onTheRoad(profile.id);
    await prisma.order.update({ where: { id: failed.id }, data: { status: OrderStatus.CUSTOMER_UNREACHABLE } });
    await transitionOrder(failed.id, OrderStatus.DELIVERY_FAILED);
    expect(await earned(profile.id)).toBe(0);
  });

  it('gives the rain bonus while Rain mode is on, and the rating bonus only after a real rating', async () => {
    await prisma.deliveryPayoutRule.updateMany({ data: { rainBonus: 15, ratingBonusThreshold: 4.5, ratingBonusAmount: 7 } });
    const { profile } = await makeRider();
    const { branch } = await makeRestaurant();
    const { order } = await makeOrder(branch.id);
    expect(await computeBasePayout(order.id, { riderId: profile.id })).toMatchObject({ rainBonus: 0, ratingBonus: 0 });
    rain = true;
    const rated = await onTheRoad(profile.id);
    await prisma.riderAssignment.update({ where: { orderId: rated.id }, data: { customerRating: 5 } });
    expect(await computeBasePayout(order.id, { riderId: profile.id })).toMatchObject({ rainBonus: 15, ratingBonus: 7 });
  });
});

describe('scheduled rules', () => {
  const at = async (d: Date) => (await getEffectivePayoutRule(null, d)).platformRule?.name;
  const inMin = (m: number) => new Date(Date.now() + m * MIN);

  it('a rule set for later waits for its start and then replaces the current one', async () => {
    expect((await publish({ name: 'Later', effectiveFrom: inMin(60).toISOString() })).status).toBe(200);
    expect([await at(new Date()), await at(inMin(59)), await at(inMin(61))]).toEqual(['Base', 'Base', 'Later']);
  });

  it('a rule with an end date hands back to the one before it', async () => {
    await publish({ name: 'Festival', effectiveFrom: inMin(60).toISOString(), effectiveTo: inMin(120).toISOString() });
    expect([await at(new Date()), await at(inMin(90)), await at(inMin(121))]).toEqual(['Base', 'Festival', 'Base']);
  });

  it('a rule for now replaces everything after it, but trips already taken keep the old one', async () => {
    await publish({ name: 'Later', effectiveFrom: inMin(60).toISOString() });
    await publish({ name: 'Now' });
    expect([await at(ago(5)), await at(new Date()), await at(inMin(90))]).toEqual(['Base', 'Now', 'Now']);
    expect((await publish({ effectiveTo: ago(1).toISOString() })).status).toBe(400);
  });
});

describe('breaks and preferences', () => {
  async function setup() {
    const { branch } = await makeRestaurant();
    const { user, profile } = await makeRider();
    await prisma.riderProfile.update({ where: { id: profile.id }, data: { currentLat: 18.52, currentLng: 73.85, expoPushToken: `tok-${profile.id}` } });
    const { order } = await makeOrder(branch.id);
    return { branch, user, profile, order };
  }

  it('a rider on a break gets nothing; when the time is up, orders come back', async () => {
    const { user, profile, order } = await setup();
    await saveRiderPreferences(profile.id, { breakMode: true, breakUntil: new Date(Date.now() + 10 * MIN) });
    asRider(user.id);
    expect(await (await pool({} as any)).json()).toEqual([]);
    expect((await claim({} as any, { params: Promise.resolve({ orderId: order.id }) })).status).toBe(409);
    expect(await targetRidersForNewOrder(order.id)).toEqual([]);
    expect(await suggestRiders(order.id)).toEqual([]);
    await expect(assignRider(order.id, profile.id)).rejects.toMatchObject({ code: 'on_break' });

    await saveRiderPreferences(profile.id, { breakUntil: ago(1) });
    expect((await (await pool({} as any)).json()).map((o: any) => o.orderId)).toContain(order.id);
    expect(await targetRidersForNewOrder(order.id)).toHaveLength(1);
    expect((await claim({} as any, { params: Promise.resolve({ orderId: order.id }) })).status).toBe(200);
  });

  it('a rider without saved preferences is dispatched as before', async () => {
    const { profile, order } = await setup();
    expect(await targetRidersForNewOrder(order.id)).toHaveLength(1);
    await autoAssign(order.id);
    expect(await prisma.riderAssignment.findUnique({ where: { orderId: order.id } })).toMatchObject({ riderId: profile.id, status: 'PENDING', acceptedAt: null });
  });

  it('respects notify radius, auto-accept, batch size and preferred zones', async () => {
    const { branch, profile, order } = await setup();
    await saveRiderPreferences(profile.id, { notifyRadiusKm: 5, autoAccept: true, maxBatchSize: 1 });
    await prisma.riderProfile.update({ where: { id: profile.id }, data: { currentLat: 18.6 } }); // about 9 km away
    expect(await targetRidersForNewOrder(order.id)).toEqual([]);
    await saveRiderPreferences(profile.id, { notifyRadiusKm: 12 });
    expect(await targetRidersForNewOrder(order.id)).toHaveLength(1);

    await autoAssign(order.id);
    const a = await prisma.riderAssignment.findUniqueOrThrow({ where: { orderId: order.id } });
    expect([a.status, !!a.acceptedAt, pushed[0][2]]).toEqual(['ACCEPTED', true, true]);
    const { order: second } = await makeOrder(branch.id);
    expect(await autoAssign(second.id)).toBeNull(); // carries one order at a time

    const { profile: near } = await makeRider();
    const { profile: fan } = await makeRider();
    await prisma.riderProfile.update({ where: { id: near.id }, data: { currentLat: 18.52, currentLng: 73.85 } });
    await prisma.riderProfile.update({ where: { id: fan.id }, data: { currentLat: 18.53, currentLng: 73.85 } }); // 1.1 km
    expect((await suggestRiders(second.id))[0].riderId).toBe(near.id);
    await saveRiderPreferences(fan.id, { preferredZones: ['fc road'] });
    expect((await suggestRiders(second.id))[0].riderId).toBe(fan.id);
  });
});
