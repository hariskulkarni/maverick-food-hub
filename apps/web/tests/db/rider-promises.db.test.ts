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
import { POST as answer } from '@/app/api/rider/dedicated/route';
import { GET as me } from '@/app/api/rider/me/route';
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
  const payout = await prisma.riderPayout.create({ data: { riderId: profile.id, amount: 70, status: 'PAID', upiId: encryptField('zubin@upi'), reference: '412345678901' } });
  await prisma.riderProfile.update({ where: { id: profile.id }, data: { totalEarnings: 70 } });
  const other = await makeRider();
  const referral = await prisma.riderReferral.create({ data: { referrerId: other.profile.id, code: `c-${phone}`, refereePhone: phone, refereeName: 'Zubin', bonusAmount: 500 } });

  expect(await deleteRiderAccount(profile.id)).toMatchObject({ ok: true, openCases: 1 });
  const clean = 'I am [removed], call [removed] or pay [removed] Order 12 was late.';
  expect(await prisma.riderSupportMessage.findUniqueOrThrow({ where: { id: old.messages[0]!.id } })).toMatchObject({ authorName: null, body: clean });
  expect((await prisma.sosAlert.findUniqueOrThrow({ where: { id: sos.id } })).note).toBe(clean);
  const paid = await prisma.riderPayout.findUniqueOrThrow({ where: { id: payout.id } });
  expect([Number(paid.amount), paid.reference, paid.upiId]).toEqual([70, '412345678901', null]);
  expect(await prisma.riderReferral.findUniqueOrThrow({ where: { id: referral.id } })).toMatchObject({ refereePhone: null, refereeName: null });
  expect((await prisma.riderIncidentReport.findUniqueOrThrow({ where: { id: incident.id } })).description).toBe(text); // still open

  await prisma.riderIncidentReport.update({ where: { id: incident.id }, data: { status: 'CLOSED' } });
  expect(await deleteRiderAccount(profile.id)).toMatchObject({ ok: true, openCases: 0 });
  expect((await prisma.riderIncidentReport.findUniqueOrThrow({ where: { id: incident.id } })).description).toBe(clean);
  expect(await prisma.riderSupportMessage.count({ where: { ticket: { riderId: profile.id }, authorName: { not: null } } })).toBe(0);
});

it('a rider rides for one restaurant only after saying yes', async () => {
  const { restaurant, branch } = await makeRestaurant();
  restaurantId = restaurant.id;
  const { user, profile } = await makeRider();
  const phone = `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  await prisma.user.update({ where: { id: user.id }, data: { phone } });
  await prisma.riderProfile.update({ where: { id: profile.id }, data: { branchId: branch.id } });
  const type = async () => (await prisma.riderProfile.findUniqueOrThrow({ where: { id: profile.id } })).riderType;

  expect((await answer(req({ restaurantId, accept: true }))).status).toBe(403);
  expect((await ask(req({ phone }))).status).toBe(202);
  expect((await ask(req({ phone }))).status).toBe(409);
  expect([await type(), (await messages(profile.id)).length]).toEqual(['FLEET', 1]);

  asRider(user.id);
  expect((await (await me()).json()).dedicatedAskedBy).toEqual({ id: restaurantId, name: restaurant.name });
  expect((await answer(req({ restaurantId: 'another', accept: true }))).status).toBe(409);
  expect((await answer(req({ restaurantId, accept: false }))).status).toBe(200);
  expect((await answer(req({ restaurantId, accept: true }))).status).toBe(409); // a no closes the question
  expect(await type()).toBe('FLEET');

  await ask(req({ phone }));
  expect((await answer(req({ restaurantId, accept: true }))).status).toBe(200);
  expect(await type()).toBe('DEDICATED');
});
