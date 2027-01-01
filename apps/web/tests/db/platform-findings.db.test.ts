/** Real-PostgreSQL proof of the platform pages: reports, restaurants, brands, audit log. */
import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const session = { user: { id: 'sa', role: 'SUPER_ADMIN', name: 'Super' } };
vi.mock('@/server/auth', () => ({ auth: async () => session }));
vi.mock('@/server/tenancy', async (real) => ({ ...(await real<object>()), requireSuperAdmin: async () => session.user, requireCapability: async () => session }));
vi.mock('next/navigation', async (real) => ({ ...(await real<object>()), useRouter: () => ({}), useSearchParams: () => new URLSearchParams(), usePathname: () => '/' }));
vi.mock('@/server/revalidate', () => ({ revalidateRestaurantSurfaces: vi.fn() }));
vi.mock('@/server/api-auth', async (real) => ({ ...(await real<object>()), requireSuperAdminApi: async () => session, requireCapabilityApi: async () => session }));

import { GET as cancellations } from '@/app/api/platform/reports/cancellations/route';
import { POST as restore } from '@/app/api/platform/restaurants/[id]/restore/route';
import { DELETE as deleteRestaurant, GET as readRestaurant, PATCH as editRestaurant } from '@/app/api/platform/restaurants/[id]/route';
import { POST as archive } from '@/app/api/platform/restaurants/[id]/archive/route';
import { POST as suspend } from '@/app/api/platform/restaurants/[id]/suspend/route';
import { POST as approve } from '@/app/api/platform/restaurants/[id]/approve/route';
import { POST as reject } from '@/app/api/platform/restaurants/[id]/reject/route';
import { PATCH as editTicket } from '@/app/api/platform/support/[id]/route';
import { GET as kycList } from '@/app/api/platform/kyc/route';
import { POST as newZone } from '@/app/api/platform/surge-zones/route';
import { approveRequest } from '@/server/approvals';
import { eraseCustomer } from '@/server/erase-customer';
import { POST as newBrand } from '@/app/api/platform/brands/route';
import { DELETE as suspendBrand, PATCH as editBrand } from '@/app/api/platform/brands/[id]/route';
import { POST as acknowledge } from '@/app/api/platform/escalations/[id]/acknowledge/route';
import { PATCH as editQr } from '@/app/api/platform/qr/[id]/route';
import { POST as newChallenge } from '@/app/api/admin/challenges/route';
import { PATCH as editChallenge } from '@/app/api/admin/challenges/[id]/route';
import { loadPlatformChallenges } from '@/app/admin/challenges/load-challenges';
import { platformKpis } from '@/server/platform-analytics';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { renderToStaticMarkup } from 'react-dom/server';
import Dashboard from '@/app/platform/page';
import AuditLogPage from '@/app/platform/audit-log/page';
import UsersPage from '@/app/platform/users/page';
import { POST as newModule } from '@/app/api/platform/training-modules/route';
import { PATCH as editModule } from '@/app/api/platform/training-modules/[id]/route';
import { PUT as saveBonus } from '@/app/api/platform/signup-bonus/route';
import { PATCH as editTeam } from '@/app/api/platform/iam/users/[id]/route';
import { makeAccount, prisma, uid } from './fixtures';
import { makeRider } from './rider-fixtures';

it('the cancellations report keeps an order that was refunded afterwards, and leaves out a refund without a cancellation', async () => {
  const acc = await makeAccount();
  const at = new Date('2034-02-02T10:00:00Z');
  const make = (status: string, cancelledAt: Date | null) => prisma.order.create({
    data: {
      code: `CX-${uid()}`, branchId: acc.branch.id, customerId: acc.customer.id, status: status as never, paymentMethod: 'RAZORPAY',
      subtotal: 300, total: 300, placedAt: at, cancelledAt, refunds: { create: { amount: 300, status: 'COMPLETED', destination: 'WALLET' } },
    },
  });
  const refunded = await make('REFUNDED', at);
  const old = await make('CANCELLED_BY_ADMIN', null);
  const notCancelled = await make('REFUNDED', null);
  const csv = await (await cancellations(new NextRequest('http://x/r?from=2034-02-02T00:00:00Z&to=2034-02-02T18:00:00Z'))).text();
  expect(csv).toMatch(new RegExp(`${refunded.code}.*300\\.00`));
  expect(csv).toContain(old.code);
  expect(csv).not.toContain(notCancelled.code);
});

const send = (body?: unknown) => new NextRequest('http://x/r', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });

it('a restored restaurant gets its web address back, unless another one has it', async () => {
  const { restaurant } = await makeAccount();
  const slug = `back-${uid()}`.toLowerCase();
  const archive = () => prisma.restaurant.update({ where: { id: restaurant.id }, data: { slug: `${slug}--del-abc123`, deletedAt: new Date(), status: 'SUSPENDED' } });
  await archive();
  expect(await (await restore(send(), at(restaurant.id))).json()).toMatchObject({ restaurant: { slug }, addressTaken: null });
  await archive();
  const other = await makeAccount();
  await prisma.restaurant.update({ where: { id: other.restaurant.id }, data: { slug } });
  expect(await (await restore(send(), at(restaurant.id))).json()).toMatchObject({ restaurant: { slug: `${slug}--del-abc123` }, addressTaken: slug });
  expect((await restore(send(), at('nope'))).status).toBe(404);
});

it('a reserved address is refused on edit', async () => {
  const { restaurant } = await makeAccount();
  expect((await editRestaurant(send({ slug: 'admin' }), at(restaurant.id))).status).toBe(400);
});

it('a commission above 50 is refused, but one that is already stored does not stop other edits', async () => {
  const { restaurant } = await makeAccount();
  const edit = async (body: object) => (await editRestaurant(send(body), at(restaurant.id))).status;
  expect([await edit({ commissionPct: 50 }), await edit({ commissionPct: 50.5 })]).toEqual([200, 400]);
  await prisma.restaurant.update({ where: { id: restaurant.id }, data: { commissionPct: 60 } });
  expect([await edit({ tagline: 'New', commissionPct: 60 }), await edit({ commissionPct: 55 })]).toEqual([200, 400]);
  expect(await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id } })).toMatchObject({ tagline: 'New' });
});

it('the failing readiness checks are told before approval only', async () => {
  const { restaurant } = await makeAccount();
  const failing = async (status: 'PENDING' | 'ACTIVE') => {
    await prisma.restaurant.update({ where: { id: restaurant.id }, data: { status } });
    return (await (await readRestaurant(send(), at(restaurant.id))).json()).failingChecks.map((c: { key: string }) => c.key);
  };
  expect((await failing('PENDING')).length).toBeGreaterThan(0);
  expect(await failing('ACTIVE')).toEqual([]);
});

it('a restaurant sees the running challenges of the platform and its brand, without totals', async () => {
  const brand = async () => (await prisma.brand.create({ data: { name: `B ${uid()}`, slug: `b-${uid()}`.toLowerCase() } })).id;
  const [own, other] = [await brand(), await brand()];
  const make = async (over: object) => (await prisma.challenge.create({ data: { name: `C ${uid()}`, type: 'ORDER_COUNT', target: 5, rewardType: 'FREE_DELIVERY', rewardValue: 0, validFrom: new Date('2026-01-01'), ...over } as never })).id;
  const shown = [await make({}), await make({ brandId: own })];
  const hidden = [await make({ isActive: false }), await make({ validTo: new Date('2026-02-01') }), await make({ validFrom: new Date('2099-01-01') }), await make({ brandId: other })];
  const list = await loadPlatformChallenges(own);
  const ids = list.map((c) => c.id);
  expect(ids).toEqual(expect.arrayContaining(shown));
  for (const id of hidden) expect(ids).not.toContain(id);
  expect(list.every((c) => c.counters === null && !('totalIssued' in c))).toBe(true);
});

it('a brand needs a slug that can be made, and can be reactivated', async () => {
  expect((await newBrand(send({ name: '   ' }))).status).toBe(400);
  const telugu = await newBrand(send({ name: 'రుచి వంటలు' }));
  expect([telugu.status, (await telugu.json()).error]).toEqual([400, expect.stringContaining('slug')]);
  const { id } = await (await newBrand(send({ name: 'రుచి వంటలు', slug: `ruchi-${uid()}` }))).json();
  await suspendBrand(send(), at(id));
  expect((await prisma.brand.findUniqueOrThrow({ where: { id } })).status).toBe('SUSPENDED');
  expect((await editBrand(send({ status: 'ACTIVE' }), at(id))).status).toBe(200);
  expect((await prisma.brand.findUniqueOrThrow({ where: { id } })).status).toBe('ACTIVE');
});

it('a solved alert cannot be acknowledged again, and a missing QR code is a 404', async () => {
  const acc = await makeAccount();
  const order = await prisma.order.create({ data: { code: `AK-${uid()}`, branchId: acc.branch.id, customerId: acc.customer.id, paymentMethod: 'COD', subtotal: 1, total: 1 } });
  const alert = await prisma.orderEscalation.create({ data: { orderId: order.id, type: 'KITCHEN_DELAY', status: 'OPEN', message: 'x' } as never });
  expect((await acknowledge(send(), at(alert.id))).status).toBe(200);
  await prisma.orderEscalation.update({ where: { id: alert.id }, data: { status: 'RESOLVED' } });
  expect((await acknowledge(send(), at(alert.id))).status).toBe(409);
  expect((await prisma.orderEscalation.findUniqueOrThrow({ where: { id: alert.id } })).status).toBe('RESOLVED');
  expect((await editQr(send({ isActive: false }), at('nope'))).status).toBe(404);
});

it('a challenge needs a name, an end after its start and a fitting reward, also on edit', async () => {
  const good = { name: 'Five orders', type: 'ORDER_COUNT', target: 5, window: 'CUSTOM', rewardType: 'PERCENT_OFF', rewardValue: 10, rewardValidityDays: 30, validFrom: '2034-01-01T00:00:00.000Z', validTo: '2034-02-01T00:00:00.000Z' };
  const made = await newChallenge(send(good));
  expect(made.status, await made.clone().text()).toBeLessThan(300);
  const body = await made.json();
  const id = body.id ?? body.challenge.id;
  for (const wrong of [{ name: '   ' }, { validFrom: 'junk' }, { validTo: '2033-01-01T00:00:00.000Z' }, { rewardValue: 150 }, { rewardType: 'FIXED_OFF', rewardValue: 0 }]) {
    expect((await newChallenge(send({ ...good, ...wrong }))).status, JSON.stringify(wrong)).toBe(400);
    expect((await editChallenge(send(wrong), at(id))).status, JSON.stringify(wrong)).toBe(400);
  }
  expect((await editChallenge(send({ name: 'Six orders' }), at(id))).status).toBe(200);
});

it('our own settings row is not counted as a restaurant', async () => {
  const before = (await platformKpis()).restaurants;
  const had = await prisma.restaurant.count({ where: { id: PLATFORM_RESTAURANT_ID } });
  const { restaurant } = await makeAccount();
  if (!had) await prisma.restaurant.create({ data: { id: PLATFORM_RESTAURANT_ID, name: 'Platform (internal)', slug: PLATFORM_RESTAURANT_ID, ownerUserId: restaurant.ownerUserId, status: 'ACTIVE' } as never });
  expect((await platformKpis()).restaurants).toBe(before + 1);
});

it('the dashboard adds all cancelled states together and shows states outside the usual list', async () => {
  const acc = await makeAccount();
  for (const status of ['CANCELLED_BY_ADMIN', 'CANCELLED_BY_CUSTOMER', 'RIDER_REACHED_CUSTOMER'] as const) {
    await prisma.order.create({ data: { code: `DB-${uid()}`, branchId: acc.branch.id, customerId: acc.customer.id, status, paymentMethod: 'COD', subtotal: 1, total: 1 } });
  }
  const html = renderToStaticMarkup(await Dashboard());
  expect(html).toContain('Rider at the door');
  expect(html).not.toContain('CANCELLED_BY');
});

/** The props of the first element that has `key`, anywhere in a server page's output. */
function propsWith(node: unknown, key: string): Record<string, any> | null {
  if (Array.isArray(node)) { for (const n of node) { const hit = propsWith(n, key); if (hit) return hit; } return null; }
  const props = (node as { props?: Record<string, any> } | null)?.props;
  if (!props) return null;
  return key in props ? props : propsWith(props.children, key);
}

it('the audit log tells the true total, loads older entries and ignores a day that does not exist', async () => {
  const entityId = uid();
  await prisma.auditLog.createMany({ data: Array.from({ length: 205 }, () => ({ action: 'x.test', entityType: 'Test', entityId })) });
  const page = async (sp: object) => propsWith(await AuditLogPage({ searchParams: Promise.resolve({ q: entityId, ...sp }) }), 'facets')!;
  expect(await page({ from: 'zz', to: '2026-99-99' })).toMatchObject({ total: 205, initial: { length: 200 } });
  expect(await page({ take: '400' })).toMatchObject({ total: 205, initial: { length: 205 } });
});

it('the users list tells who is suspended', async () => {
  const { customer } = await makeAccount();
  await prisma.user.update({ where: { id: customer.id }, data: { suspendedAt: new Date() } });
  const list = async (state: string) => propsWith(await UsersPage({ searchParams: Promise.resolve({ q: customer.email!, state }) }), 'filters')!.initial;
  expect(await list('suspended')).toMatchObject([{ id: customer.id, suspendedAt: expect.any(String) }]);
  expect(await list('deleted')).toEqual([]);
});

it('a training module without lessons cannot be published, and two equal answers are refused', async () => {
  const made = { title: `Empty ${uid()}`, audience: 'RIDER', category: 'SAFETY' };
  expect((await newModule(send({ ...made, isActive: true }))).status).toBe(400);
  const res = await newModule(send(made));
  const { module } = await res.json();
  expect(res.status).toBe(201);
  const patch = (body: object) => editModule(send(body), at(module.id));
  expect(await (await patch({ isActive: true })).json()).toEqual({ error: 'Add at least one lesson before publishing.' });
  // A module from before this check, with its own title as text.
  await prisma.trainingModule.update({ where: { id: module.id }, data: { contentBody: made.title } });
  expect((await patch({ isActive: true })).status).toBe(400);
  const question = { prompt: 'Which one?', correctIndex: 0 };
  expect((await patch({ questions: [{ ...question, options: ['a', ' a'] }] })).status).toBe(400);
  expect((await patch({ isActive: true, lessons: [{ kind: 'TEXT', title: 'One', body: 'x' }], questions: [{ ...question, options: ['a', 'b'] }] })).status).toBe(200);
});

it('the signup bonus refuses a cap above the total, and stores no cap when it is automatic', async () => {
  const before = await prisma.signupBonusConfig.findUnique({ where: { id: 'singleton' } });
  const body = { isActive: false, totalAmount: 300, splitCount: 3, perOrderCap: null, minOrderValue: null, phoneCheckEnabled: true, ipCheckEnabled: true, deviceCheckEnabled: false, validityDays: 90 };
  expect((await saveBonus(send({ ...body, perOrderCap: 900 }))).status).toBe(400);
  expect((await saveBonus(send(body))).status).toBe(200);
  expect((await prisma.signupBonusConfig.findUniqueOrThrow({ where: { id: 'singleton' } })).perOrderCap).toBeNull();
  if (before) await prisma.signupBonusConfig.update({ where: { id: 'singleton' }, data: before });
});

it('a new role ends the open session, so the person signs in again with it', async () => {
  const user = await prisma.user.create({ data: { email: `team-${uid()}@example.test`, role: 'GUEST' } });
  const open = await prisma.userSession.create({ data: { userId: user.id } });
  expect((await editTeam(send({ role: 'ADMIN_ASSIST' }), at(user.id))).status).toBe(200);
  expect((await prisma.userSession.findUniqueOrThrow({ where: { id: open.id } })).revokedAt).not.toBeNull();
});

it('the record of the platform settings is no restaurant: nothing may change, archive or delete it', async () => {
  if (!(await prisma.restaurant.count({ where: { id: PLATFORM_RESTAURANT_ID } }))) {
    const { restaurant } = await makeAccount();
    await prisma.restaurant.create({ data: { id: PLATFORM_RESTAURANT_ID, name: 'Platform (internal)', slug: PLATFORM_RESTAURANT_ID, ownerUserId: restaurant.ownerUserId, status: 'SUSPENDED' } as never });
  }
  const row = () => prisma.restaurant.findUniqueOrThrow({ where: { id: PLATFORM_RESTAURANT_ID } });
  const before = await row();
  const calls = { PATCH: editRestaurant, DELETE: deleteRestaurant, archive, suspend, approve, restore, reject };
  for (const [name, call] of Object.entries(calls)) {
    expect((await call(send({ name: 'Changed', reason: 'A reason that is long enough' }), at(PLATFORM_RESTAURANT_ID))).status, name).toBe(404);
    expect(await row(), name).toEqual(before);
  }
  // A request from before this rule is not carried out either.
  for (const action of ['restaurant.suspend', 'restaurant.archive']) {
    const old = await prisma.approvalRequest.create({ data: { action, capability: 'restaurants:write', resourceType: 'Restaurant', resourceId: PLATFORM_RESTAURANT_ID, payload: { restaurantId: PLATFORM_RESTAURANT_ID }, summary: 'x', requestedById: before.ownerUserId } });
    expect(await approveRequest(old.id, { id: before.ownerUserId })).toMatchObject({ ok: false });
    expect(await row()).toEqual(before);
  }
});

it('a reopened ticket loses its resolved time', async () => {
  const { customer } = await makeAccount();
  const ticket = await prisma.supportTicket.create({ data: { customerId: customer.id, type: 'OTHER', message: 'x' } });
  const set = async (status: string) => { expect((await editTicket(send({ status }), at(ticket.id))).status).toBe(200); return (await prisma.supportTicket.findUniqueOrThrow({ where: { id: ticket.id } })).resolvedAt; };
  expect(await set('RESOLVED')).not.toBeNull();
  expect(await set('OPEN')).toBeNull();
  await set('CLOSED');
  expect(await set('IN_PROGRESS')).toBeNull();
});

it('a removed customer account is not counted as a customer', async () => {
  const box = (html: string, label: string) => Number(new RegExp(`>${label}</[^>]+>(?:<[^>]+>)*([\\d,]+)<`).exec(html)![1].replace(/,/g, ''));
  const count = async () => [(await platformKpis()).customers, box(renderToStaticMarkup(await UsersPage({ searchParams: Promise.resolve({}) })), 'Customers')];
  const before = await count();
  const { customer } = await makeAccount();
  expect(await count()).toEqual(before.map((n) => n + 1));
  await prisma.$transaction((tx) => eraseCustomer(tx, customer.id));
  expect(await count()).toEqual(before);
});

it('the document boxes count 30 days, and those that expire soon', async () => {
  vi.stubEnv('NEXTAUTH_SECRET', 'test-secret');
  const counts = async () => (await (await kycList(new NextRequest('http://x/r'))).json()).counts;
  const before = await counts();
  const { profile } = await makeRider();
  const day = (n: number) => new Date(Date.now() + n * 86_400_000);
  const doc = (type: string, status: string, reviewedAt: Date, expiresOn: Date | null = null) => prisma.riderKycDocument.create({ data: { riderId: profile.id, type, status, reviewedAt, expiresOn, fileUrl: 'x' } as never });
  await doc('DRIVING_LICENSE', 'APPROVED', day(-1), day(10));
  await doc('PAN_CARD', 'APPROVED', day(-60), day(90));
  await doc('AADHAAR', 'REJECTED', day(-60));
  expect(await counts()).toEqual({ ...before, APPROVED: before.APPROVED + 1, EXPIRING_30D: before.EXPIRING_30D + 1 });
});

it('a busy area needs a place, not 0, 0', async () => {
  const zone = { name: `Zone ${uid()}`, centerLat: 17.4, centerLng: 78.4, radiusKm: 2, multiplier: 1.5 };
  expect((await newZone(send({ ...zone, centerLat: 0, centerLng: 0 }))).status).toBe(400);
  expect((await newZone(send(zone))).status).toBeLessThan(300);
});
