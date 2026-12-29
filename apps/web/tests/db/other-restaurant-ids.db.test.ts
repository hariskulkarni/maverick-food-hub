/**
 * Real records of two restaurants on real Postgres: every id route of the payment, POS and staff screens answers the
 * other restaurant's id exactly like an id that does not exist, and changes nothing. Only the session is stubbed. (PG refunds: h-tenant.test.ts.)
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64'); // fake test key
  process.env.NOVARYQ_INTEGRATION_ENABLED = 'true';
  delete process.env.REDIS_URL;
  return { session: null as null | { user: { id: string; role: string } } };
});
vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => h.session) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: vi.fn(async () => undefined) } }));

import { NextRequest } from 'next/server';
import { POST as heldOrder } from '@/app/api/admin/pg/held-orders/[exceptionId]/route';
import { POST as testPayment } from '@/app/api/admin/razorpay/test/payments/[id]/route';
import { POST as replay } from '@/app/api/admin/integrations/novaryq/syncs/[id]/replay/route';
import { DELETE as staffRemove, PATCH as staffRole } from '@/app/api/admin/onboarding/staff/[userId]/route';
import { POST as reassign } from '@/app/api/admin/orders/[id]/reassign/route';
import { GET as orderGet } from '@/app/api/admin/orders/[id]/route';
import { prisma } from '@/server/db';
import { makePendingOrder, makeSession, makeTenant, uid, type Tenant } from './h-support';

let A: Tenant;
let B: Tenant;
const as = (id: string, role = 'ADMIN') => void (h.session = { user: { id, role } });
const req = (body?: unknown, method = 'POST', url = 'http://localhost/x') => new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const answer = async (r: Response | Promise<Response>) => { const x = await r; return { status: x.status, body: await x.json() }; };
const p = <K extends string>(key: K, id: string) => ({ params: Promise.resolve({ [key]: id } as Record<K, string>) });

/** The other restaurant's id and an invented one: the same 404. */
async function sameAsUnknown(call: (id: string) => Response | Promise<Response>, foreignId: string) {
  as(A.ownerId);
  const [foreign, unknown] = [await answer(call(foreignId)), await answer(call(`none-${uid()}`))];
  expect(foreign).toEqual(unknown);
  expect(foreign.status).toBe(404);
}

beforeAll(async () => {
  [A, B] = [await makeTenant(), await makeTenant()];
  await prisma.restaurant.updateMany({ where: { id: { in: [A.restaurantId, B.restaurantId] } }, data: { status: 'ACTIVE' } });
});
afterAll(() => prisma.$disconnect());

describe("another restaurant's id", () => {
  it('held paid order: not decided, and its own admin can decide it', async () => {
    const order = await makePendingOrder(B, 5000);
    const { attempt } = await makeSession(B, order.id, 5000);
    const ex = await prisma.pgReconException.create({ data: { kind: 'RELEASE_HELD', restaurantId: B.restaurantId, orderId: order.id, attemptId: attempt.id, detail: { reason: 'stale_release' }, dedupeKey: uid() } });
    for (const decision of ['CONFIRM', 'DECLINE']) await sameAsUnknown((id) => heldOrder(req({ decision }), p('exceptionId', id)), ex.id);
    expect((await prisma.pgReconException.findUniqueOrThrow({ where: { id: ex.id } })).status).toBe('OPEN');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('PAYMENT_PENDING');
    as(B.ownerId);
    expect((await answer(heldOrder(req({ decision: 'DECLINE' }), p('exceptionId', ex.id)))).status).toBe(200);
  });

  it('Razorpay test payment: every action refused', async () => {
    const row = await prisma.razorpayTestPayment.create({ data: { restaurantId: B.restaurantId, keyId: 'rzp_test_x', kind: 'CHECKOUT', amountPaise: 1000, gatewayOrderId: `order_${uid()}` } });
    for (const body of [{ action: 'check' }, { action: 'refund', amountPaise: 100 }]) await sameAsUnknown((id) => testPayment(req(body), p('id', id)), row.id);
    expect(await prisma.razorpayTestPayment.findUniqueOrThrow({ where: { id: row.id } })).toEqual(row);
  });

  it('POS sync: not requeued, also when the restaurant is named in the address', async () => {
    const order = await makePendingOrder(B, 5000);
    const sync = await prisma.novaryqOrderSync.create({ data: { orderId: order.id, restaurantId: B.restaurantId, state: 'DEAD', attempts: 9 } });
    await sameAsUnknown((id) => replay(req(), p('id', id)), sync.id);
    await sameAsUnknown((id) => replay(req(undefined, 'POST', `http://localhost/x?restaurantId=${B.restaurantId}`), p('id', id)), sync.id);
    expect(await prisma.novaryqOrderSync.findUniqueOrThrow({ where: { id: sync.id } })).toMatchObject({ state: 'DEAD', attempts: 9 });
    as(B.ownerId);
    expect((await answer(replay(req(), p('id', sync.id)))).status).toBe(200);
    await prisma.novaryqOrderSync.delete({ where: { id: sync.id } }); // the push worker tests share this database
  });

  it('staff account: role and access unchanged', async () => {
    const cook = await prisma.user.create({ data: { role: 'KITCHEN', email: `cook-${uid()}@example.test` } });
    await prisma.restaurantUser.create({ data: { restaurantId: B.restaurantId, userId: cook.id, role: 'KITCHEN' } });
    await sameAsUnknown((id) => staffRole(req({ role: 'ADMIN' }, 'PATCH'), p('userId', id)), cook.id);
    await sameAsUnknown((id) => staffRemove(req(undefined, 'DELETE'), p('userId', id)), cook.id);
    expect(await prisma.restaurantUser.findMany({ where: { userId: cook.id }, select: { role: true } })).toEqual([{ role: 'KITCHEN' }]);
  });

  it('reassigning a rider: the same answer, for a running and a finished order', async () => {
    const order = await makePendingOrder(B, 5000);
    for (const status of ['PREPARING', 'DELIVERED'] as const) {
      await prisma.order.update({ where: { id: order.id }, data: { status } });
      await sameAsUnknown((id) => reassign(req({ riderId: 'r' }), p('id', id)), order.id);
    }
  });
});

describe('admin of restaurant A who only cooks at B', () => {
  it("never gets B's order on the admin board; the kitchen screen still does", async () => {
    const group = (await prisma.restaurant.create({ data: { slug: `g-${uid()}`, name: 'Group', ownerUserId: B.ownerId, status: 'ACTIVE' } })).id;
    await prisma.restaurant.updateMany({ where: { id: { in: [A.restaurantId, B.restaurantId] } }, data: { parentId: group } });
    await prisma.restaurantUser.create({ data: { restaurantId: B.restaurantId, userId: A.ownerId, role: 'KITCHEN' } });
    const [mine, theirs] = [await makePendingOrder(A, 5000), await makePendingOrder(B, 5000)];
    await prisma.order.updateMany({ where: { id: { in: [mine.id, theirs.id] } }, data: { status: 'PREPARING' } });
    as(A.ownerId);
    const get = (id: string, board = '') => answer(orderGet(req(undefined, 'GET', `http://localhost/x${board}`), p('id', id)));
    expect((await get(mine.id, '?board=admin')).status).toBe(200);
    expect(await get(theirs.id, '?board=admin')).toEqual(await get('none', '?board=admin'));
    expect((await get(theirs.id)).status).toBe(200);
    // Reassigning is an admin action: they know this order, so a plain refusal.
    expect((await answer(reassign(req({ riderId: 'r' }), p('id', theirs.id)))).status).toBe(403);
  });
});
