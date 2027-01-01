/** What a rider's phone is told, in the language of their app, and the staff alert for a locked delivery code. */
import { beforeEach, expect, it, vi } from 'vitest';
import { AssignmentStatus, OrderStatus } from '@prisma/client';

const m = vi.hoisted(() => ({ session: null as unknown, locked: vi.fn(async () => {}) }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => m.session }));
vi.mock('@/server/auth', () => ({ auth: async () => m.session }));
vi.mock('@/server/api-auth', () => ({ requireCapabilityApi: async () => m.session }));
vi.mock('@/server/notifications', () => ({ notify: { sms: async () => ({}), email: async () => ({}), whatsapp: async () => ({}) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: async () => {} }));
vi.mock('@/server/push/staff-orders', async (orig) => ({ ...(await orig<object>()), pushCodeLockedToStaff: m.locked }));
vi.mock('@/server/realtime', () => ({ publish: () => {} }));

import { POST as answerTicket } from '@/app/api/platform/rider-support/[id]/route';
import { POST as deliver } from '@/app/api/rider/assignments/[id]/deliver/route';
import { prisma } from '@/server/db';
import { SETTLED_ALERT } from '@/server/escalations';
import { transitionOrder } from '@/server/orders';
import { assignRider } from '@/server/rider-allocator';
import { findOrCreateConversation, postMessage } from '@/server/rider-messaging';
import { approveAllKyc, makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

type Sent = { to: string; title: string; body: string; channelId: string; data: Record<string, unknown> };
let sent: Sent[] = [];
beforeEach(() => {
  sent = [];
  m.locked.mockClear();
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    if (String(url).includes('exp.host')) sent.push(...JSON.parse(init.body));
    return Response.json({ data: [] });
  });
});

async function rider(language?: string) {
  const r = await makeRider();
  const token = `ExponentPushToken[${r.profile.id}]`;
  await prisma.riderProfile.update({
    where: { id: r.profile.id },
    data: { expoPushToken: token, ...(language ? { preferences: { create: { preferredLanguage: language } } } : {}) },
  });
  return { ...r, token };
}
async function onTheRoad(language?: string) {
  const r = await rider(language);
  const { order } = await makeOrder((await makeRestaurant()).branch.id, { status: OrderStatus.OUT_FOR_DELIVERY });
  const a = await makeAssignment({ orderId: order.id, riderId: r.profile.id, status: AssignmentStatus.PICKED_UP });
  return { ...r, order, a };
}
/** Pushes are not awaited by the code that sends them. */
const settle = () => new Promise((r) => setTimeout(r, 300));
const post = (body: unknown) => new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;
const TELUGU = /[\u0C00-\u0C7F]/;

it('tells the rider when staff cancel their order, in Telugu when their app is', async () => {
  for (const language of [undefined, 'te']) {
    sent = [];
    const { order, token } = await onTheRoad(language);
    await transitionOrder(order.id, OrderStatus.CANCELLED_BY_ADMIN);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ to: token, channelId: 'orders', data: { kind: 'assigned', orderId: order.id } });
    expect(sent[0]!.title).toContain(order.code);
    expect(TELUGU.test(sent[0]!.title)).toBe(language === 'te');
  }
});

it('does not tell a rider about a failed delivery they reported', async () => {
  const { order } = await onTheRoad();
  await transitionOrder(order.id, OrderStatus.DELIVERY_FAILED, { eventSource: 'RIDER' });
  await settle();
  expect(sent).toHaveLength(0);
});

it('tells the old rider when the order goes to another one', async () => {
  const [old, next] = [await rider(), await rider()];
  await approveAllKyc(next.profile.id);
  const { order } = await makeOrder((await makeRestaurant()).branch.id);
  await makeAssignment({ orderId: order.id, riderId: old.profile.id, status: AssignmentStatus.ACCEPTED });
  await assignRider(order.id, next.profile.id);
  await vi.waitFor(() => expect(sent.filter((p) => p.to === old.token)).toHaveLength(1));
  expect(sent.find((p) => p.to === old.token)).toMatchObject({ title: `Order ${order.code} went to another rider`, data: { kind: 'assigned', orderId: order.id } });
});

it('alerts staff once when the code locks on the road, until the order ends', async () => {
  const { user, order, a } = await onTheRoad();
  m.session = { user: { id: user.id, role: 'RIDER' } };
  const wrong = () => deliver(post({ otp: '0000' }), { params: Promise.resolve({ id: a.id }) });
  for (let i = 0; i < 4; i++) expect((await wrong()).status).toBe(400);
  expect((await wrong()).status).toBe(429);
  expect((await wrong()).status).toBe(429);
  const alerts = await prisma.orderEscalation.findMany({ where: { orderId: order.id } });
  expect(alerts).toMatchObject([{ type: 'DELIVERY_CODE_LOCKED', severity: 'HIGH', status: 'OPEN' }]);
  expect(m.locked).toHaveBeenCalledTimes(1);

  const settled = () => prisma.orderEscalation.count({ where: { orderId: order.id, OR: SETTLED_ALERT } });
  expect(await settled()).toBe(0);
  await prisma.order.update({ where: { id: order.id }, data: { status: OrderStatus.DELIVERED } });
  expect(await settled()).toBe(1);
});

it('says that staff wrote, never what they wrote', async () => {
  const r = await rider('te');
  const secret = 'private-words-123';
  const c = await findOrCreateConversation({ riderId: r.profile.id, party: 'SUPER_ADMIN', restaurantId: null });
  await postMessage(c.id, 'RIDER', null, secret); // their own message: no push
  await postMessage(c.id, 'SUPER_ADMIN', secret, secret);
  await vi.waitFor(() => expect(sent).toHaveLength(1));

  const ticket = await prisma.riderSupportTicket.create({ data: { riderId: r.profile.id, subject: secret } });
  m.session = { user: { id: r.user.id, name: secret, role: 'SUPER_ADMIN' } };
  expect((await answerTicket(post({ body: secret }), { params: Promise.resolve({ id: ticket.id }) })).status).toBe(201);
  await vi.waitFor(() => expect(sent).toHaveLength(2));

  expect(sent.map((p) => [p.channelId, p.data.kind])).toEqual([['messages', 'message'], ['messages', 'ticket']]);
  expect(JSON.stringify(sent)).not.toContain(secret);
  expect(sent.every((p) => TELUGU.test(p.title) && TELUGU.test(p.body))).toBe(true);
});
