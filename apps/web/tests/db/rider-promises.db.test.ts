/** Real-PostgreSQL proof of what riders are promised: a reason for money taken off, pay for a failed trip, cash receipts, erased details, and a yes before riding for one restaurant. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssignmentStatus, OrderStatus } from '@prisma/client';

let session: any = null;
let restaurantId = '';
process.env.NEXTAUTH_SECRET ||= 'ci-only-not-a-secret'; // UPI ids are stored encrypted
vi.mock('@/server/rider-auth', () => ({ auth: async () => session, readRiderBearer: async () => ({ kind: 'none' }), riderForbidden: async () => new Response('Forbidden', { status: 403 }) }));
vi.mock('@/server/auth', () => ({ auth: async () => session }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => session, requireRestaurantAdminApi: async () => session }));
vi.mock('@/server/tenancy', () => ({ requireRestaurant: async () => prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId } }) }));
vi.mock('@/server/notifications', () => ({ notify: { sms: async () => ({}), email: async () => ({}), whatsapp: async () => ({}) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: async () => {} }));
vi.mock('@/server/rider-push', () => ({ sendOrderLostPush: async () => {}, sendStaffMessagePush: async () => {}, notifyRidersOfNewOrder: async () => {}, sendBatchInvitationPush: async () => {}, sendAssignmentPush: async () => {} }));
vi.mock('@/server/realtime', () => ({ publish: () => {} }));

import { prisma } from '@/server/db';
import { encryptField } from '@/server/crypto';
import { transitionOrder } from '@/server/orders';
import { deleteRiderAccount, deletionBlockers } from '@/server/rider-deletion';
import { payoutIsLate } from '@/lib/rider-payout-due';
import { PATCH as adjust } from '@/app/api/platform/riders/[id]/route';
import { PATCH as decide } from '@/app/api/platform/failed-trips/[id]/route';
import { POST as fail } from '@/app/api/rider/assignments/[id]/fail/route';
import { GET as earnings } from '@/app/api/rider/earnings/route';
import { GET as cash } from '@/app/api/rider/cod/route';
import { POST as reconcile } from '@/app/api/platform/cod/[id]/reconcile/route';
import { POST as mismatch } from '@/app/api/platform/cod/[id]/mark-mismatch/route';
import { POST as ask } from '@/app/api/admin/dedicated-riders/route';
import { DELETE as remove } from '@/app/api/admin/dedicated-riders/[id]/route';
import { PATCH as dispatch } from '@/app/api/platform/riders/[id]/dispatch/route';
import { POST as waive } from '@/app/api/platform/cod/[id]/waive/route';
import { paidTwice } from '@/lib/checkout-helpers';
import { loadDedicatedRoster } from '@/server/dedicated-roster';
import { codCashInHand } from '@/server/rider-cod';
import { SETTLEMENT_ORDER_SELECT, settlementLineOf } from '@/server/settlement';
import { POST as answer } from '@/app/api/rider/dedicated/route';
import { GET as me } from '@/app/api/rider/me/route';
import { GET as appRefund } from '@/app/api/app/admin/platform/orders/[id]/refund/route';
import { cashHeld } from '../../../admin-native/lib/fleet';
import { makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

const req = (body: unknown = {}) => new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as any;
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const asRider = (id: string) => (session = { user: { id, role: 'RIDER' } });
const asAdmin = (id = 'admin') => (session = { user: { id, role: 'SUPER_ADMIN' } });
const earned = async (id: string) => Number((await prisma.riderProfile.findUniqueOrThrow({ where: { id } })).totalEarnings);
const messages = async (riderId: string) => (await prisma.riderConversationMessage.findMany({ where: { conversation: { riderId } }, orderBy: { createdAt: 'asc' } })).map((m) => m.body);

async function onTheRoad(riderId: string, status: OrderStatus = OrderStatus.OUT_FOR_DELIVERY) {
  const { branch } = await makeRestaurant();
  const { order } = await makeOrder(branch.id, { status });
  const trip = await makeAssignment({ orderId: order.id, riderId, status: AssignmentStatus.PICKED_UP, pickedUpAt: new Date(), baseEarningsAmt: 40, bonusAmt: 10, earningsAmt: 50 });
  return { order, trip };
}

beforeEach(() => void asAdmin());

it('money is taken off only with a reason, and the rider is told', async () => {
  const { profile } = await makeRider();
  for (const bonusReason of [undefined, '   ']) expect((await adjust(req({ earningsBonus: -20, bonusReason }), at(profile.id))).status).toBe(400);
  expect([await earned(profile.id), await messages(profile.id)]).toEqual([0, []]);
  expect(await (await adjust(req({ earningsBonus: -20, bonusReason: 'Paid twice' }), at(profile.id))).json()).toEqual({ ok: true, riderTold: true });
  expect(await earned(profile.id)).toBe(-20);
  expect((await messages(profile.id))[0]).toMatch(/₹20 .*Paid twice/);
});

describe('a trip that failed after pickup', () => {
  it('pays the full fixed amount once, after staff confirm, also when two people press at once', async () => {
    const { user, profile } = await makeRider();
    const { order, trip } = await onTheRoad(profile.id);
    asRider(user.id);
    expect((await fail(req({ reason: 'CUSTOMER_UNREACHABLE' }), at(trip.id))).status).toBe(200);
    expect(await earned(profile.id)).toBe(0);
    expect((await deletionBlockers(profile.id)).join()).toMatch(/1 failed delivery/);

    asAdmin();
    const both = await Promise.all([decide(req({ pay: true }), at(trip.id)), decide(req({ pay: true }), at(trip.id))]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    await transitionOrder(order.id, OrderStatus.CANCELLED_BY_ADMIN); // closing the order later pays nothing more
    expect((await decide(req({ pay: true }), at(trip.id))).status).toBe(409);
    expect(await earned(profile.id)).toBe(50);
    expect((await messages(profile.id)).length).toBe(1);
    asRider(user.id);
    expect((await (await earnings()).json()).recent[0]).toMatchObject({ orderCode: `${order.code} (not delivered)`, earnings: 50 });
  });

  it('pays nothing when it was the rider’s fault, for a test order, or for a delivery that is not over', async () => {
    const { user, profile } = await makeRider();
    const fault = await onTheRoad(profile.id);
    const test = await onTheRoad(profile.id);
    const running = await onTheRoad(profile.id);
    await prisma.order.update({ where: { id: test.order.id }, data: { isTest: true } });
    asRider(user.id);
    for (const t of [fault, test]) await fail(req({ reason: 'CUSTOMER_WRONG_ADDRESS' }), at(t.trip.id));
    asAdmin();
    expect((await decide(req({ pay: false }), at(fault.trip.id))).status).toBe(400); // a reason is needed
    expect((await decide(req({ pay: false, reason: 'Food was dropped' }), at(fault.trip.id))).status).toBe(200);
    for (const t of [fault, test, running]) expect((await decide(req({ pay: true }), at(t.trip.id))).status).toBe(409);
    expect(await earned(profile.id)).toBe(0);
    expect(await messages(profile.id)).toEqual([expect.stringContaining('Food was dropped')]);
  });

  it('support cancelling after "customer unreachable" leaves the full pay to the same decision', async () => {
    const { profile } = await makeRider();
    const { order, trip } = await onTheRoad(profile.id, OrderStatus.RIDER_REACHED_CUSTOMER);
    await transitionOrder(order.id, OrderStatus.CUSTOMER_UNREACHABLE);
    await transitionOrder(order.id, OrderStatus.CANCELLED_BY_ADMIN);
    expect(await earned(profile.id)).toBe(0);
    expect((await decide(req({ pay: true }), at(trip.id))).status).toBe(200);
    expect(await earned(profile.id)).toBe(50);
  });
});

it('a withdrawal is late after 3 working days; a Sunday does not count', () => {
  const asked = new Date('2027-01-07T10:00:00+05:30'); // a Thursday: due by the end of Monday
  expect(payoutIsLate(asked, new Date('2027-01-11T23:00:00+05:30'))).toBe(false);
  expect(payoutIsLate(asked, new Date('2027-01-12T00:30:00+05:30'))).toBe(true);
});

it('the rider sees a receipt for cash handed in, also for a part of it, and none for cash still held', async () => {
  const { user, profile } = await makeRider();
  const staff = await prisma.user.create({ data: { role: 'SUPER_ADMIN', name: 'Asha' } });
  const { branch } = await makeRestaurant();
  const row = async () => {
    const { order } = await makeOrder(branch.id, { status: OrderStatus.DELIVERED, total: 500 });
    return prisma.codCollection.create({ data: { orderId: order.id, riderId: profile.id, amountToCollect: 500, amountCollected: 500, status: 'COLLECTED' } });
  };
  const [full, part, held] = [await row(), await row(), await row()];
  asAdmin(staff.id);
  expect((await reconcile(req(), at(full.id))).status).toBe(200);
  expect((await mismatch(req({ amount: 300 }), at(part.id))).status).toBe(200);
  asRider(user.id);
  const { collections } = await (await cash()).json();
  const of = (id: string) => collections.find((c: any) => c.id === id);
  expect(of(full.id).receipt).toMatchObject({ amount: 500, takenBy: 'Asha' });
  expect(of(full.id).notes).toMatch(/^Received ₹500 on .* by Asha\.$/); // what the installed app shows
  expect(of(part.id).receipt).toMatchObject({ amount: 300, takenBy: 'Asha' });
  expect([of(held.id).receipt, of(held.id).notes]).toEqual([null, null]);
});

it('deletion takes name, phone and UPI ID out of closed records, keeps amounts, and finishes open cases on a second run', async () => {
  const { user, profile } = await makeRider();
  const phone = `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  await prisma.user.update({ where: { id: user.id }, data: { name: 'Zubin Testwala', phone: `+91${phone}` } });
  const text = `I am Zubin, call +91 ${phone.slice(0, 5)} ${phone.slice(5)} or pay zubin@upi. Order 12 was late.`;
  const ticket = (subject: string, status: 'OPEN' | 'CLOSED') =>
    prisma.riderSupportTicket.create({ data: { riderId: profile.id, subject, status, messages: { create: { authorName: 'Zubin Testwala', body: text } } }, include: { messages: true } });
  const old = await ticket('Pay', 'CLOSED');
  const { DELETION_TICKET_SUBJECT } = await import('@/lib/rider-consent');
  await ticket(DELETION_TICKET_SUBJECT, 'OPEN');
  const incident = await prisma.riderIncidentReport.create({ data: { riderId: profile.id, type: 'OTHER', description: text } });
  const sos = await prisma.sosAlert.create({ data: { riderId: profile.id, status: 'RESOLVED', note: text } });
  const payout = await prisma.riderPayout.create({ data: { riderId: profile.id, amount: 70, status: 'PAID', upiId: encryptField('zubin@upi'), reference: '412345678912' } });
  await prisma.riderProfile.update({ where: { id: profile.id }, data: { totalEarnings: 70 } });
  const other = await makeRider();
  const referral = await prisma.riderReferral.create({ data: { referrerId: other.profile.id, code: `c-${phone}`, refereePhone: phone, refereeName: 'Zubin', bonusAmount: 500 } });

  expect(await deleteRiderAccount(profile.id)).toMatchObject({ ok: true, openCases: 1 });
  const clean = 'I am [removed], call [removed] or pay [removed] Order 12 was late.';
  expect(await prisma.riderSupportMessage.findUniqueOrThrow({ where: { id: old.messages[0]!.id } })).toMatchObject({ authorName: null, body: clean });
  expect((await prisma.sosAlert.findUniqueOrThrow({ where: { id: sos.id } })).note).toBe(clean);
  const paid = await prisma.riderPayout.findUniqueOrThrow({ where: { id: payout.id } });
  expect([Number(paid.amount), paid.reference, paid.upiId]).toEqual([70, '412345678912', null]);
  expect(await prisma.riderReferral.findUniqueOrThrow({ where: { id: referral.id } })).toMatchObject({ refereePhone: null, refereeName: null });
  expect((await prisma.riderIncidentReport.findUniqueOrThrow({ where: { id: incident.id } })).description).toBe(text); // still open

  await prisma.riderIncidentReport.update({ where: { id: incident.id }, data: { status: 'CLOSED' } });
  expect(await deleteRiderAccount(profile.id)).toMatchObject({ ok: true, openCases: 0 });
  expect((await prisma.riderIncidentReport.findUniqueOrThrow({ where: { id: incident.id } })).description).toBe(clean);
  expect(await prisma.riderSupportMessage.count({ where: { ticket: { riderId: profile.id }, authorName: { not: null } } })).toBe(0);
});

describe('riding for one restaurant only', () => {
  const NEUTRAL = { asked: { ending: expect.stringMatching(/^\d{4}$/), at: expect.any(String) } };
  const newPhone = () => `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  const row = (id: string) => prisma.riderProfile.findUniqueOrThrow({ where: { id } });
  const told = (id: string, n: number) => vi.waitFor(async () => expect(await messages(id)).toHaveLength(n));
  async function setup(branch = false) {
    const made = await makeRestaurant();
    restaurantId = made.restaurant.id;
    const { user, profile } = await makeRider();
    const phone = newPhone();
    await prisma.user.update({ where: { id: user.id }, data: { phone } });
    if (branch) await prisma.riderProfile.update({ where: { id: profile.id }, data: { branchId: made.branch.id } });
    return { ...made, user, profile, phone, say: async (accept: boolean, id = restaurantId) => { asRider(user.id); const r = await answer(req({ restaurantId: id, accept })); asAdmin(); return r.status; } };
  }

  it('a rider without a branch is asked and becomes dedicated only after a yes', async () => {
    const { restaurant, user, profile, phone, say } = await setup();
    expect((await answer(req({ restaurantId, accept: true }))).status).toBe(403);
    expect((await ask(req({ phone }))).status).toBe(202);
    await told(profile.id, 1);
    expect((await messages(profile.id))[0]).toContain('flavrly.in/rider');
    asRider(user.id);
    expect((await (await me()).json()).dedicatedAskedBy).toEqual({ id: restaurantId, name: restaurant.name, ordersToOwnRiders: false });
    await prisma.restaurant.update({ where: { id: restaurantId }, data: { riderDispatchMode: 'DEDICATED_FIRST' } });
    expect((await (await me()).json()).dedicatedAskedBy.ordersToOwnRiders).toBe(true);
    expect(await say(true, 'another')).toBe(409);
    expect((await row(profile.id)).riderType).toBe('FLEET');
    expect(await say(true)).toBe(200);
    expect(await row(profile.id)).toMatchObject({ riderType: 'DEDICATED', dedicatedRestaurantId: restaurantId });
  });

  it('the answer and the log look the same for a rider, an unknown number, a customer and a rider who cannot be asked', async () => {
    const { phone, profile } = await setup();
    const unapproved = await makeRider({ approved: false });
    const suspended = await makeRider();
    const taken = await makeRider();
    const other = await makeRestaurant();
    await prisma.riderProfile.update({ where: { id: taken.profile.id }, data: { riderType: 'DEDICATED', dedicatedRestaurantId: other.restaurant.id } });
    const customer = await prisma.user.create({ data: { role: 'CUSTOMER', name: 'Cust' } });
    const phones = [phone, newPhone()];
    for (const id of [unapproved.user.id, suspended.user.id, taken.user.id, customer.id]) {
      const p = newPhone();
      phones.push(p);
      await prisma.user.update({ where: { id }, data: { phone: p, ...(id === suspended.user.id ? { suspendedAt: new Date() } : {}) } });
    }
    for (const p of [...phones, phone]) { // the last one is asked already
      const r = await ask(req({ phone: p }));
      expect(r.status).toBe(202);
      const body = await r.json();
      expect(body).toEqual(NEUTRAL);
      expect(body.asked.ending).toBe(p.slice(-4));
    }
    await told(profile.id, 1);
    for (const r of [unapproved, suspended, taken]) expect([await messages(r.profile.id), (await row(r.profile.id)).dedicatedAskedRestaurantId]).toEqual([[], null]);
    const log = await prisma.auditLog.findMany({ where: { action: 'rider.dedicated.ask', restaurantId }, orderBy: { createdAt: 'asc' } });
    expect(log.map((l) => l.after)).toEqual([...phones, phone].map((p) => ({ ending: p.slice(-4) })));
    expect((await ask(req({ phone: '12345' }))).status).toBe(400);
  });

  it('the roster shows an asked rider only as the end of the number, like a number of nobody', async () => {
    const { restaurant, user, profile, phone, say } = await setup();
    await prisma.user.update({ where: { id: user.id }, data: { name: 'Asked Rider' } });
    const nobody = newPhone();
    for (const p of [phone, nobody]) expect((await ask(req({ phone: p }))).status).toBe(202);
    const before = await loadDedicatedRoster(restaurant as never);
    expect(before.riders).toEqual([]);
    expect(before.asked).toHaveLength(2);
    for (const a of before.asked) expect(a).toEqual({ ending: expect.stringMatching(/^\d{4}$/), at: expect.any(String) });
    for (const secret of [profile.id, user.id, 'Asked Rider', phone]) expect(JSON.stringify(before)).not.toContain(secret);
    expect(await say(true)).toBe(200);
    const after = await loadDedicatedRoster(restaurant as never);
    expect(after.riders).toEqual([expect.objectContaining({ id: profile.id, name: 'Asked Rider', own: true })]);
    expect(after.asked.map((a) => a.ending)).toEqual([nobody.slice(-4)]);
  });

  it('a restaurant can ask 20 times a day', async () => {
    await setup();
    for (let i = 0; i < 20; i++) expect((await ask(req({ phone: newPhone() }))).status).toBe(202);
    expect((await ask(req({ phone: newPhone() }))).status).toBe(429);
  });

  it('after a no, the same restaurant waits 7 days; another one does not', async () => {
    const { phone, profile, say } = await setup();
    const first = restaurantId;
    await ask(req({ phone }));
    await told(profile.id, 1);
    expect(await say(false)).toBe(200);
    expect(await say(true)).toBe(409); // a no closes the question
    expect(await (await ask(req({ phone }))).json()).toEqual(NEUTRAL);
    expect((await row(profile.id)).dedicatedAskedRestaurantId).toBeNull();

    restaurantId = (await makeRestaurant()).restaurant.id;
    await ask(req({ phone }));
    await told(profile.id, 2);
    expect(await say(false)).toBe(200);

    restaurantId = first;
    vi.useFakeTimers({ now: Date.now() + 7 * 86_400_000 + 60_000, toFake: ['Date'] });
    try {
      await ask(req({ phone }));
    } finally {
      vi.useRealTimers();
    }
    expect((await row(profile.id)).dedicatedAskedRestaurantId).toBe(first);
  });

  it('a restaurant hears why not about a rider of its own branch', async () => {
    const { phone, profile, say } = await setup(true);
    expect(await (await ask(req({ phone }))).json()).toEqual({ ...NEUTRAL, riderTold: true });
    expect((await ask(req({ phone }))).status).toBe(409);
    expect(await messages(profile.id)).toHaveLength(1);
    await say(false);
    const again = await ask(req({ phone }));
    expect([again.status, (await again.json()).error]).toEqual([409, expect.stringContaining('7 days')]);
  });

  it('a super admin also only asks; FLEET withdraws the question', async () => {
    const { profile, say } = await setup();
    const set = (body: object) => dispatch(req(body), at(profile.id));
    const r = await set({ riderType: 'DEDICATED', dedicatedRestaurantId: restaurantId });
    expect(await r.json()).toMatchObject({ riderType: 'FLEET', dedicatedRestaurantId: null, dedicatedAskedRestaurantId: restaurantId, riderTold: true });
    expect((await set({ riderType: 'FLEET' })).status).toBe(200);
    expect((await row(profile.id)).dedicatedAskedRestaurantId).toBeNull();
    expect(await say(true)).toBe(409);
    expect((await row(profile.id)).riderType).toBe('FLEET');
  });

  it('a rider with cash of the restaurant stays dedicated until it is cleared; then the rider is told and the restaurant keeps the cash', async () => {
    const { profile, branch, restaurant } = await setup();
    await prisma.riderProfile.update({ where: { id: profile.id }, data: { riderType: 'DEDICATED', dedicatedRestaurantId: restaurantId } });
    const { order } = await makeOrder(branch.id, { status: OrderStatus.OUT_FOR_DELIVERY, total: 500 });
    await makeAssignment({ orderId: order.id, riderId: profile.id, status: AssignmentStatus.PICKED_UP, baseEarningsAmt: 40, bonusAmt: 0, earningsAmt: 40 });
    const cod = await prisma.codCollection.create({ data: { orderId: order.id, riderId: profile.id, amountToCollect: 500, status: 'PENDING_COLLECTION' } });
    const refused = async () => {
      expect((await remove(req(), at(profile.id))).status).toBe(409);
      expect((await dispatch(req({ riderType: 'FLEET' }), at(profile.id))).status).toBe(409);
      expect([(await row(profile.id)).riderType, await messages(profile.id)]).toEqual(['DEDICATED', []]);
    };
    await refused(); // on the way to take the cash
    await prisma.riderAssignment.updateMany({ where: { orderId: order.id }, data: { status: AssignmentStatus.DELIVERED } });
    await prisma.order.update({ where: { id: order.id }, data: { status: OrderStatus.DELIVERED, deliveredAt: new Date() } });
    await prisma.codCollection.update({ where: { id: cod.id }, data: { status: 'COLLECTED', amountCollected: 500 } });
    await refused(); // holds it

    expect((await waive(req(), at(cod.id))).status).toBe(200);
    const line = async () => settlementLineOf(await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: SETTLEMENT_ORDER_SELECT }), restaurant);
    const before = await line();
    expect(before.collectedByMerchant).toBe(500);
    expect((await remove(req(), at(profile.id))).status).toBe(200);
    expect(await row(profile.id)).toMatchObject({ riderType: 'FLEET', dedicatedRestaurantId: null });
    expect(await messages(profile.id)).toEqual([expect.stringContaining(`no longer ride only for ${restaurant.name}`)]);
    expect(await codCashInHand(prisma, profile.id)).toBe(0);
    expect(await line()).toEqual(before); // Flavrly does not pay out cash that the restaurant has
    expect((await remove(req(), at(profile.id))).status).toBe(404);
  });

  describe('the restaurant confirms that it has the cash', () => {
    const line = async (orderId: string, cfg: object) =>
      settlementLineOf(await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: SETTLEMENT_ORDER_SELECT }), cfg as never);
    const cashOrder = async (riderId: string, branchId: string, amount: number) => {
      const { order } = await makeOrder(branchId, { status: OrderStatus.DELIVERED, total: amount });
      await prisma.order.update({ where: { id: order.id }, data: { deliveredAt: new Date() } });
      await prisma.codCollection.create({ data: { orderId: order.id, riderId, amountToCollect: amount, amountCollected: amount, status: 'COLLECTED' } });
      return order.id;
    };
    const cod = (orderId: string) => prisma.codCollection.findUniqueOrThrow({ where: { orderId } });
    const received = (amount: unknown) => req({ cashReceived: true, amount });
    async function dedicated() {
      const s = await setup();
      const staff = await prisma.user.create({ data: { role: 'ADMIN', name: 'Meena' } });
      session = { user: { id: staff.id, role: 'ADMIN' } };
      await prisma.riderProfile.update({ where: { id: s.profile.id }, data: { riderType: 'DEDICATED', dedicatedRestaurantId: restaurantId } });
      return { ...s, staff };
    }

    it('settles exactly the amount shown, tells the rider, and settlement stays the same', async () => {
      const { profile, branch, restaurant, staff } = await dedicated();
      const orders = [await cashOrder(profile.id, branch.id, 500), await cashOrder(profile.id, branch.id, 250.5)];
      const before = await Promise.all(orders.map((o) => line(o, restaurant)));
      const shown = await remove(req(), at(profile.id));
      const refusal = await shown.json();
      expect([shown.status, refusal]).toEqual([409, expect.objectContaining({ reason: 'cash_open', amount: 750.5 })]);
      expect(cashHeld({ body: refusal })).toBe(750.5); // what the staff app asks about
      for (const bad of [received(undefined), received(-1), received('750.5')]) expect((await remove(bad, at(profile.id))).status).toBe(400);

      orders.push(await cashOrder(profile.id, branch.id, 100)); // one more delivery before the admin confirms
      before.push(await line(orders[2]!, restaurant));
      const changed = await remove(received(750.5), at(profile.id));
      expect([changed.status, (await changed.json()).amount]).toEqual([409, 850.5]);
      expect([(await row(profile.id)).riderType, (await cod(orders[0]!)).status, await messages(profile.id)]).toEqual(['DEDICATED', 'COLLECTED', []]);

      expect((await remove(received(850.5), at(profile.id))).status).toBe(200);
      expect((await row(profile.id)).riderType).toBe('FLEET');
      for (const o of orders) expect(await cod(o)).toMatchObject({ status: 'WAIVED', reconciledBy: staff.id, notes: 'The restaurant has this cash.' });
      expect(await messages(profile.id)).toEqual([expect.stringMatching(/handed over ₹850\.50? in cash/)]);
      expect(await codCashInHand(prisma, profile.id)).toBe(0);
      expect(await Promise.all(orders.map((o) => line(o, restaurant)))).toEqual(before);
      expect(before[0]!.collectedByMerchant).toBe(500);
      const log = await prisma.auditLog.findMany({ where: { action: 'cod.restaurant_received', entityId: profile.id } });
      expect(log).toEqual([expect.objectContaining({ actorId: staff.id, restaurantId, after: expect.objectContaining({ amount: 850.5 }) })]);
    });

    it('leaves the cash of another restaurant alone: it is Flavrly\'s again; the cash of the group is included', async () => {
      const { profile, branch } = await dedicated();
      const other = await makeRestaurant();
      const child = await makeRestaurant();
      await prisma.restaurant.update({ where: { id: child.restaurant.id }, data: { parentId: restaurantId } });
      const [own, group, foreign] = [await cashOrder(profile.id, branch.id, 500), await cashOrder(profile.id, child.branch.id, 200), await cashOrder(profile.id, other.branch.id, 300)];
      expect((await remove(received(1000), at(profile.id))).status).toBe(409);
      expect((await remove(received(700), at(profile.id))).status).toBe(200);
      expect([(await cod(own)).status, (await cod(group)).status]).toEqual(['WAIVED', 'WAIVED']);
      expect(await cod(foreign)).toMatchObject({ status: 'COLLECTED', notes: null, reconciledBy: null });
      expect(await codCashInHand(prisma, profile.id)).toBe(300);
    });

    it('works for the restaurant of the rider only, and not while a cash order is on the way', async () => {
      const { profile, branch } = await dedicated();
      const mine = restaurantId;
      await cashOrder(profile.id, branch.id, 500);
      restaurantId = (await makeRestaurant()).restaurant.id;
      expect((await remove(received(500), at(profile.id))).status).toBe(404);
      restaurantId = mine;
      const { order } = await makeOrder(branch.id, { status: OrderStatus.OUT_FOR_DELIVERY, total: 80 });
      await makeAssignment({ orderId: order.id, riderId: profile.id, status: AssignmentStatus.PICKED_UP, baseEarningsAmt: 40, bonusAmt: 0, earningsAmt: 40 });
      await prisma.codCollection.create({ data: { orderId: order.id, riderId: profile.id, amountToCollect: 80, status: 'PENDING_COLLECTION' } });
      const r = await remove(received(500), at(profile.id));
      expect([r.status, (await r.json()).reason]).toEqual([409, 'cash_delivery']);
      expect((await row(profile.id)).riderType).toBe('DEDICATED');
    });

    it('two presses settle once', async () => {
      const { profile, branch } = await dedicated();
      await cashOrder(profile.id, branch.id, 500);
      const both = await Promise.all([remove(received(500), at(profile.id)), remove(received(500), at(profile.id))]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
      expect(await messages(profile.id)).toHaveLength(1);
      expect(await prisma.auditLog.count({ where: { action: 'cod.restaurant_received', entityId: profile.id } })).toBe(1);
    });

    it('an order that was also paid online still counts as paid twice', async () => {
      const { profile, branch, restaurant } = await dedicated();
      const orderId = await cashOrder(profile.id, branch.id, 500);
      await prisma.payment.create({ data: { orderId, method: 'RAZORPAY', status: 'CAPTURED', amount: 500, currency: 'INR', providerName: 'razorpay', credentialOwnerId: 'platform' } });
      const before = await line(orderId, restaurant);
      expect((await remove(received(500), at(profile.id))).status).toBe(200);
      expect(await line(orderId, restaurant)).toEqual(before);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payments: true, codCollection: true } });
      expect(paidTwice(order)).toBe(500);
      expect(await (await appRefund(req(), at(orderId))).json()).toMatchObject({ remaining: 1000, suggested: 500 });
    });
  });
});
