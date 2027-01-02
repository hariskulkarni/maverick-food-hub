/** Real-PostgreSQL proof of who gets an order offered, settled cash, a dedicated rider's cash, bonuses in the earnings, and withdrawals. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssignmentStatus, OrderStatus } from '@prisma/client';

let session: any = null;
process.env.NEXTAUTH_SECRET ||= 'ci-only-not-a-secret'; // UPI ids are stored encrypted
vi.mock('@/server/rider-auth', () => ({ auth: async () => session }));
vi.mock('@/server/auth', () => ({ auth: async () => session }));
vi.mock('@/server/api-auth', () => ({
  requireSuperAdminApi: async () => session,
  requireCapabilityApi: async () => session,
  forbidden: (m: string) => Response.json({ message: m }, { status: 403 }),
}));
vi.mock('@/server/tenancy', () => ({ requireSuperAdmin: async () => session }));
vi.mock('@/server/notifications', () => ({ notify: { sms: async () => ({}), email: async () => ({}), whatsapp: async () => ({}) } }));
vi.mock('@/server/rider-push', () => ({ sendOrderLostPush: async () => {}, sendStaffMessagePush: async () => {}, notifyRidersOfNewOrder: async () => {}, sendBatchInvitationPush: async () => {}, sendAssignmentPush: async () => {} }));
vi.mock('@/server/realtime', () => ({ publish: () => {} }));
vi.mock('@/server/platform-settings', () => ({
  getRiderKycGate: async () => false,
  getRiderMaxActiveOrders: async () => 3,
  getRiderEarningsGoals: async () => ({ daily: 1500, weekly: 9000 }),
  getRiderRainMode: async () => false,
  getRiderReferralBonus: async () => referralBonus,
}));

import { prisma } from '@/server/db';
import { codCashInHand, codLimitAllows } from '@/server/rider-cod';
import { applyIncentivesForDelivery, computeAvailableBalance } from '@/server/rider-payments';
import { assignRider, suggestRiders } from '@/server/rider-allocator';
import { maybeOfferAsBatch } from '@/server/batch-dispatch';
import { getDemandPoints } from '@/server/rider-dispatch';
import { deletionBlockers } from '@/server/rider-deletion';
import { targetRidersForNewOrder } from '@/server/rider-sourcing';
import { GET as pool } from '@/app/api/rider/pool/route';
import { POST as claim } from '@/app/api/rider/pool/[orderId]/claim/route';
import { GET as earnings } from '@/app/api/rider/earnings/route';
import { GET as statement } from '@/app/api/rider/reports/statement/route';
import { POST as withdraw } from '@/app/api/rider/payouts/route';
import { PATCH as preferences } from '@/app/api/rider/preferences/route';
import { POST as waive } from '@/app/api/platform/cod/[id]/waive/route';
import { POST as reconcile } from '@/app/api/platform/cod/[id]/reconcile/route';
import { POST as collected } from '@/app/api/platform/cod/[id]/mark-collected/route';
import { POST as mismatch } from '@/app/api/platform/cod/[id]/mark-mismatch/route';
import { PATCH as settlePayout } from '@/app/api/platform/rider-payouts/[id]/route';
import { POST as publishPayRule } from '@/app/api/platform/payouts/route';
import { GET as riderCash } from '@/app/api/rider/cod/route';
import { PATCH as dispatch } from '@/app/api/platform/riders/[id]/dispatch/route';
import { PATCH as adjust } from '@/app/api/platform/riders/[id]/route';
import { PATCH as advanceReferral } from '@/app/api/platform/rider-referrals/[id]/route';
import { PATCH as reviewKyc } from '@/app/api/platform/kyc/[id]/route';
import { PUT as dispatchSettings } from '@/app/api/platform/dispatch-settings/route';
import { POST as newZone } from '@/app/api/platform/surge-zones/route';
import { PATCH as editZone } from '@/app/api/platform/surge-zones/[id]/route';
import { POST as newIncentive } from '@/app/api/platform/rider-incentives/route';
import { PATCH as editIncentive } from '@/app/api/platform/rider-incentives/[id]/route';
import { PUT as payOverride } from '@/app/api/platform/riders/[id]/payout-override/route';
import { POST as reachCustomer } from '@/app/api/rider/assignments/[id]/reach-customer/route';
import { PATCH as moveShift } from '@/app/api/rider/shifts/[id]/route';
import { POST as bookShift } from '@/app/api/rider/shifts/route';
import { POST as refer } from '@/app/api/rider/referrals/route';
import { addDaysToKey, istInputValue, istTodayKey } from '@/lib/ist';
import { makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

let referralBonus = 500;
const req = (body: unknown = {}) => new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as any;
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const asRider = (userId: string) => (session = { user: { id: userId, role: 'RIDER' } });
const asAdmin = () => (session = { user: { id: 'admin', role: 'SUPER_ADMIN' } });

async function cashRow(riderId: string, status: 'PENDING_COLLECTION' | 'COLLECTED' = 'COLLECTED', amount = 500) {
  const { branch } = await makeRestaurant();
  const { order } = await makeOrder(branch.id, { status: OrderStatus.DELIVERED, total: amount });
  return prisma.codCollection.create({
    data: { orderId: order.id, riderId, amountToCollect: amount, status, amountCollected: status === 'COLLECTED' ? amount : null },
  });
}

beforeEach(async () => {
  asAdmin();
  await prisma.riderProfile.updateMany({ data: { isOnline: false } });
  await prisma.riderIncentive.updateMany({ data: { isActive: false } });
});

describe('only delivery orders reach riders', () => {
  it.each(['PICKUP', 'DINE_IN'] as const)('%s: not in the pool, not claimable, not pushed, not assigned, not batched', async (fulfillmentType) => {
    const { branch, restaurant } = await makeRestaurant();
    await prisma.restaurant.update({ where: { id: restaurant.id }, data: { name: restaurant.slug } });
    const { user, profile } = await makeRider();
    await prisma.riderProfile.update({ where: { id: profile.id }, data: { expoPushToken: `t-${profile.id}`, currentLat: 18.52, currentLng: 73.85 } });
    const { order } = await makeOrder(branch.id);
    asRider(user.id);
    const offered = async () => ((await (await pool(new Request('http://t/x') as any)).json()) as { orderId: string }[]).some((o) => o.orderId === order.id);
    const demand = async () => (await getDemandPoints()).some((p) => p.name.startsWith(restaurant.slug));
    // The same order as a delivery does reach them.
    expect([await offered(), (await targetRidersForNewOrder(order.id)).length, (await suggestRiders(order.id)).length, await demand()]).toEqual([true, 1, 1, true]);

    await prisma.order.update({ where: { id: order.id }, data: { fulfillmentType } });
    expect([await offered(), (await targetRidersForNewOrder(order.id)).length, (await suggestRiders(order.id)).length, await demand()]).toEqual([false, 0, 0, false]);
    expect((await claim(req(), { params: Promise.resolve({ orderId: order.id }) })).status).toBe(409);
    await expect(assignRider(order.id, profile.id)).rejects.toMatchObject({ message: 'This is not a delivery order, so it does not need a rider.' });
    expect(await maybeOfferAsBatch(order.id)).toEqual({ invited: 0 });
    expect(await prisma.riderAssignment.count({ where: { orderId: order.id } })).toBe(0);
  });
});

describe('settled cash is final', () => {
  it('no action changes a reconciled or waived row, also when two people press at once', async () => {
    const { profile } = await makeRider();
    for (const settle of [reconcile, waive]) {
      const row = await cashRow(profile.id);
      expect((await settle(req(), at(row.id))).status).toBe(200);
      const before = await prisma.codCollection.findUniqueOrThrow({ where: { id: row.id } });
      for (const again of [waive, reconcile, collected, mismatch]) expect((await again(req({ amount: 1 }), at(row.id))).status).toBe(409);
      expect(await prisma.codCollection.findUniqueOrThrow({ where: { id: row.id } })).toEqual(before);
    }
    const race = await cashRow(profile.id);
    const both = await Promise.all([waive(req(), at(race.id)), reconcile(req(), at(race.id))]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('cash not collected yet cannot be waived; a mismatch can', async () => {
    const { profile } = await makeRider();
    const row = await cashRow(profile.id, 'PENDING_COLLECTION');
    expect((await waive(req(), at(row.id))).status).toBe(409);
    expect((await mismatch(req({ amount: 300 }), at(row.id))).status).toBe(200);
    expect((await waive(req(), at(row.id))).status).toBe(200);
  });
});

describe('missing cash stays with the rider', () => {
  it('a part payment, a mismatch or a count of 0 never raises what the rider can withdraw; only the received part, a full settlement or a waiver does', async () => {
    const { user, profile } = await makeRider();
    const { restaurant } = await makeRestaurant();
    await prisma.riderProfile.update({ where: { id: profile.id }, data: { totalEarnings: 5000 } });
    const row = await cashRow(profile.id, 'COLLECTED', 1038.5);
    const now = async () => [await computeAvailableBalance(profile.id), await codCashInHand(prisma, profile.id)];
    expect(await now()).toEqual([3961.5, 1038.5]);

    expect((await collected(req({ amount: 0 }), at(row.id))).status).toBe(400);
    expect((await collected(req({ amount: 2000 }), at(row.id))).status).toBe(400);
    expect((await collected(req({ amount: 100 }), at(row.id))).status).toBe(200);
    expect(await now()).toEqual([3961.5, 1038.5]);

    expect((await mismatch(req(), at(row.id))).status).toBe(400); // how much arrived must be said
    expect((await mismatch(req({ amount: 1038.5 }), at(row.id))).status).toBe(409);
    expect((await mismatch(req({ amount: 100 }), at(row.id))).status).toBe(200);
    expect(await now()).toEqual([4061.5, 938.5]);

    // The same figure on the rider's screen, in the limit for new cash orders, and for becoming dedicated or leaving.
    asRider(user.id);
    expect((await (await riderCash()).json()).cashInHand).toBe(938.5);
    asAdmin();
    expect(await codLimitAllows(prisma, profile.id, 2100)).toMatchObject({ ok: false, outstanding: 938.5 });
    expect((await dispatch(req({ riderType: 'DEDICATED', dedicatedRestaurantId: restaurant.id }), at(profile.id))).status).toBe(409);
    expect((await deletionBlockers(profile.id)).join()).toMatch(/cash/);

    // Only the amount due settles it, and the audit log keeps the amounts.
    for (const amount of [100, 99_999]) expect((await reconcile(req({ amount }), at(row.id))).status).toBe(409);
    expect((await reconcile(req({ amount: 1038.5 }), at(row.id))).status).toBe(200);
    expect(await now()).toEqual([5000, 0]);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: row.id }, orderBy: { createdAt: 'desc' } });
    expect([Number((log.before as any).amountCollected), Number((log.after as any).amountCollected)]).toEqual([100, 1038.5]);

    const lost = await cashRow(profile.id, 'COLLECTED', 500);
    await mismatch(req({ amount: 0 }), at(lost.id));
    expect(await now()).toEqual([4500, 500]);
    expect((await waive(req(), at(lost.id))).status).toBe(200);
    expect(await now()).toEqual([5000, 0]);
  });

  it('an order paid online at the door is no mismatch and reconciles with no cash', async () => {
    const { profile } = await makeRider();
    const row = await cashRow(profile.id, 'COLLECTED', 400);
    await prisma.codCollection.update({ where: { id: row.id }, data: { amountCollected: 0 } });
    expect((await mismatch(req({ amount: 0 }), at(row.id))).status).toBe(409);
    expect(await codCashInHand(prisma, profile.id)).toBe(0);
    expect((await reconcile(req({ amount: 0 }), at(row.id))).status).toBe(200);
  });

  it('a wrong amount answers with a reason', async () => {
    const { profile } = await makeRider();
    const row = await cashRow(profile.id);
    for (const action of [collected, mismatch, reconcile, waive]) {
      const r = await action(req({ amount: -50 }), at(row.id));
      expect([r.status, (await r.json()).error]).toEqual([400, 'Enter 0 or more.']);
    }
  });
});

it('one UTR settles one withdrawal, also when two people press at once', async () => {
  const { profile } = await makeRider();
  const ask = () => prisma.riderPayout.create({ data: { riderId: profile.id, amount: 100, method: 'UPI' } });
  const utr = `utr${Date.now()}`;
  const pay = async (id: string, reference: string) => (await settlePayout(req({ status: 'PAID', reference }), at(id))).status;
  const [a, b, c] = [await ask(), await ask(), await ask()];
  expect((await Promise.all([pay(a.id, utr), pay(b.id, utr.toUpperCase())])).sort()).toEqual([200, 409]);
  expect(await pay(c.id, utr)).toBe(409);
  expect(await pay(c.id, `${utr}9`)).toBe(200);
});

describe("a dedicated rider's cash belongs to the restaurant", () => {
  it('does not reduce their pay or block deletion, while a fleet rider keeps owing it', async () => {
    const { restaurant } = await makeRestaurant();
    const { profile } = await makeRider();
    await prisma.riderProfile.update({ where: { id: profile.id }, data: { totalEarnings: 2000 } });
    const row = await cashRow(profile.id, 'COLLECTED', 900);
    expect([await computeAvailableBalance(profile.id), await codCashInHand(prisma, profile.id)]).toEqual([1100, 900]);

    // Becoming dedicated must not make Flavrly's cash disappear.
    const toDedicated = () => dispatch(req({ riderType: 'DEDICATED', dedicatedRestaurantId: restaurant.id }), at(profile.id));
    expect((await toDedicated()).status).toBe(409);
    expect((await reconcile(req(), at(row.id))).status).toBe(200);
    expect((await toDedicated()).status).toBe(200);
    // That only asked; this is the rider's yes.
    await prisma.riderProfile.update({ where: { id: profile.id }, data: { riderType: 'DEDICATED', dedicatedRestaurantId: restaurant.id } });

    await cashRow(profile.id, 'COLLECTED', 900);
    expect(await computeAvailableBalance(profile.id)).toBe(2000);
    expect((await deletionBlockers(profile.id)).join()).not.toMatch(/cash/);
  });
});

describe('bonuses are part of the earnings', () => {
  it('a target bonus, an adjustment and a referral bonus show in today, the week, the days, the list and the statement', async () => {
    const { user, profile } = await makeRider();
    const { branch } = await makeRestaurant();
    const { order } = await makeOrder(branch.id, { status: OrderStatus.DELIVERED });
    await makeAssignment({ orderId: order.id, riderId: profile.id, status: AssignmentStatus.DELIVERED, deliveredAt: new Date(), baseEarningsAmt: 40, earningsAmt: 40 }, false);
    await prisma.riderProfile.update({ where: { id: profile.id }, data: { totalEarnings: 40 } });
    const target = await prisma.riderIncentive.create({ data: { title: 'First run', period: 'DAILY', targetDeliveries: 1, bonusAmount: 60 } });
    await applyIncentivesForDelivery(profile.id);
    await prisma.riderIncentive.delete({ where: { id: target.id } }); // the bonus was paid all the same
    expect((await adjust(req({ earningsBonus: -15, bonusReason: 'Paid twice' }), at(profile.id))).status).toBe(200);

    const referee = await makeRider({ approved: false });
    const phone = '9' + String(Date.now()).slice(-9);
    await prisma.user.update({ where: { id: referee.user.id }, data: { phone: `+91${phone}` } });
    const ref = await prisma.riderReferral.create({ data: { referrerId: profile.id, code: `c-${phone}`, refereePhone: phone, bonusAmount: 500 } });
    // Nothing is paid for a person who is not riding yet.
    expect((await advanceReferral(req({ status: 'REWARDED' }), at(ref.id))).status).toBe(409);
    await prisma.riderProfile.update({ where: { id: referee.profile.id }, data: { approvedAt: new Date() } });
    expect((await advanceReferral(req({ status: 'REWARDED' }), at(ref.id))).status).toBe(200);

    asRider(user.id);
    const e = await (await earnings()).json();
    expect([e.lifetime.totalEarnings, e.today, e.week, e.last7Days.at(-1).earnings]).toEqual([585, { earnings: 585, deliveries: 1 }, { earnings: 585, deliveries: 1 }, 585]);
    expect(e.recent.map((r: any) => [r.orderCode, r.earnings]).sort()).toEqual(
      [[order.code, 40], ['Target bonus', 60], ['Adjustment by Flavrly', -15], ['Referral bonus', 500]].sort(),
    );
    const csv = await (await statement(new Request('http://t/x?format=csv') as any)).text();
    for (const line of [/Target bonus.*60\.00.*60\.00/, /Adjustment by Flavrly.*-15\.00/, /Referral bonus.*500\.00/]) expect(csv).toMatch(line);

    // Another rider sees none of it.
    asRider(referee.user.id);
    expect((await (await earnings()).json()).recent).toEqual([]);
  });
});

describe('rider requests', () => {
  it('a bank withdrawal is refused and nothing is stored; UPI works', async () => {
    const { user, profile } = await makeRider();
    await prisma.riderProfile.update({ where: { id: profile.id }, data: { totalEarnings: 300 } });
    asRider(user.id);
    expect((await withdraw(req({ amount: 100, method: 'BANK' }))).status).toBe(400);
    expect(await prisma.riderPayout.count({ where: { riderId: profile.id } })).toBe(0);
    expect((await withdraw(req({ amount: 100, method: 'UPI', upiId: 'rider@upi' }))).status).toBe(200);
  });

  it('a shift must lie ahead, within 30 days, on a day that exists', async () => {
    const { user } = await makeRider();
    asRider(user.id);
    const book = async (date: string, startTime = '10:00', endTime = '12:00') => (await bookShift(req({ date, startTime, endTime }))).status;
    const now = istInputValue(new Date()); // "YYYY-MM-DDTHH:MM" in India
    expect(await book(now.slice(0, 10), '00:00', '23:59')).toBe(400);
    expect(await book(`${Number(now.slice(0, 4)) + 1}-02-31`)).toBe(400);
    expect(await book(addDaysToKey(istTodayKey(), 31))).toBe(400);
    expect(await book(addDaysToKey(istTodayKey(), 30))).toBe(201);
  });

  it('a shift starts at most 60 minutes early', async () => {
    const { user, profile } = await makeRider();
    asRider(user.id);
    const start = async (inMinutes: number) => {
      const [date, startTime] = istInputValue(new Date(Date.now() + inMinutes * 60_000)).split('T');
      const shift = await prisma.riderShift.create({ data: { riderId: profile.id, date: new Date(date!), startTime: startTime!, endTime: '23:59' } });
      return (await moveShift(req({ status: 'STARTED' }), at(shift.id)))!.status;
    };
    expect(await start(3 * 1440)).toBe(409);
    expect(await start(65)).toBe(409);
    expect(await start(55)).toBe(200);
  });

  it('"at the customer" needs the pickup first; a referral needs a real mobile number', async () => {
    const { user, profile } = await makeRider();
    const { branch } = await makeRestaurant();
    const { order } = await makeOrder(branch.id);
    const a = await makeAssignment({ orderId: order.id, riderId: profile.id, status: AssignmentStatus.ACCEPTED });
    asRider(user.id);
    expect((await reachCustomer(req(), at(a.id))).status).toBe(409);
    expect(await prisma.orderEvent.count({ where: { orderId: order.id, type: 'ARRIVED_CUSTOMER' } })).toBe(0);
    await prisma.riderAssignment.update({ where: { id: a.id }, data: { status: AssignmentStatus.PICKED_UP } });
    expect((await reachCustomer(req(), at(a.id))).status).toBe(200);
    expect((await refer(req({ refereePhone: '0000000000' }))).status).toBe(400);
  });

  it('a new referral takes the amount set today, and an older one keeps its own', async () => {
    const { user, profile } = await makeRider();
    asRider(user.id);
    const phone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    for (referralBonus of [500, 750]) expect((await refer(req({ refereePhone: phone() }))).status).toBeLessThan(300);
    const rows = await prisma.riderReferral.findMany({ where: { referrerId: profile.id }, orderBy: { bonusAmount: 'asc' } });
    expect(rows.map((r) => Number(r.bonusAmount))).toEqual([500, 750]);
  });

  it('an open-ended break starts after an earlier timed break ran out', async () => {
    const { user, profile } = await makeRider();
    await prisma.riderPreferences.create({ data: { riderId: profile.id, breakMode: true, breakUntil: new Date(Date.now() - 60_000) } });
    asRider(user.id);
    expect((await (await preferences(req({ breakMode: true }))).json()).preferences.breakMode).toBe(true);
    expect(await prisma.riderPreferences.findUniqueOrThrow({ where: { riderId: profile.id } })).toMatchObject({ breakMode: true, breakUntil: null });
  });
});

describe('super admin forms', () => {
  const early = '2027-03-01T10:00:00.000Z';
  const late = '2027-03-02T10:00:00.000Z';

  it('a period that ends before it starts is refused on create and on edit', async () => {
    const zone = { name: 'Centre', centerLat: 16, centerLng: 80, radiusKm: 2, multiplier: 1.5 };
    expect((await newZone(req({ ...zone, activeFrom: late, activeTo: early }))).status).toBe(400);
    const z = await (await newZone(req({ ...zone, activeFrom: early, activeTo: late }))).json();
    expect((await editZone(req({ activeFrom: '2027-03-03T10:00:00.000Z' }), at(z.id))).status).toBe(400);

    const slab = { title: 'Ten runs', period: 'DAILY', targetDeliveries: 10, bonusAmount: 50 };
    expect((await newIncentive(req({ ...slab, startsAt: late, endsAt: early }))).status).toBe(400);
    const i = await (await newIncentive(req({ ...slab, startsAt: early, endsAt: late }))).json();
    expect((await editIncentive(req({ endsAt: early }), at(i.id))).status).toBe(400);
    expect((await editIncentive(req({ isActive: false }), at(i.id))).status).toBe(200);
  });

  it('a pay override needs start before end and minimum below maximum, where 0 is no maximum', async () => {
    const { profile } = await makeRider();
    const save = async (b: object) => (await payOverride(req(b), at(profile.id))).status;
    expect(await save({ basePay: 10, effectiveFrom: late, effectiveTo: early })).toBe(400);
    expect(await save({ minPayout: 90, maxPayout: 50 })).toBe(400);
    expect(await save({ minPayout: 90, maxPayout: 0 })).toBe(200);
  });

  it('a pay rule that can never work, or is far too large, is refused', async () => {
    const rules = await prisma.deliveryPayoutRule.count();
    const rule = { name: 'Test rule', baseAmount: 30, perKmAmount: 5 };
    for (const b of [{ minimumPerDelivery: 100, maxPerDelivery: 20 }, { lunchPeakStartMin: 900, lunchPeakEndMin: 700 }, { baseAmount: 1e12 }]) {
      expect((await publishPayRule(req({ ...rule, ...b }))).status).toBe(400);
    }
    expect(await prisma.deliveryPayoutRule.count()).toBe(rules);
  });

  it('dispatch numbers outside the limits are refused with the limits', async () => {
    const r = await dispatchSettings(req({ speedKph: 99999 }));
    expect([r.status, (await r.json()).error]).toEqual([400, 'speedKph: must be from 5 to 60']);
  });

  it('a document that somebody already reviewed answers with a clear message', async () => {
    const { profile } = await makeRider();
    const doc = await prisma.riderKycDocument.create({ data: { riderId: profile.id, type: 'AADHAAR', status: 'REJECTED', fileUrl: 'private:test' } });
    const r = await reviewKyc(req({ action: 'approve' }), at(doc.id));
    expect([r.status, await r.text()]).toEqual([409, expect.stringContaining('already reviewed')]);
  });
});
