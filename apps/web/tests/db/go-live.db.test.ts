/** Approval does not open a new restaurant: Go live does. A restaurant that is open today stays open with no action by anybody. */
import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));
vi.mock('@/server/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }));
vi.mock('@/server/api-auth', async (load) => ({ ...(await load<object>()), requireSuperAdminApi: async () => ({ user: { id: 's', role: 'SUPER_ADMIN' } }) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/audit', () => ({ audit: async () => {} }));
vi.mock('@/server/notifications', () => ({ notify: { email: async () => ({ ok: true }), sms: async () => ({ ok: true }) } }));

import { PaymentMethod } from '@prisma/client';
import { mappedAddress, prisma, uid } from './fixtures';
import { POST as approve } from '@/app/api/platform/restaurants/[id]/approve/route';
import { POST as ownerGoLive } from '@/app/api/admin/onboarding/go-live/route';
import { loadRestaurantPageData } from '@/app/(customer)/r/[slug]/page-data';
import { resolveBranchForSlug } from '@/app/api/r/[slug]/reservations/_helpers';
import { goLive } from '@/server/onboarding';
import { phoneOrderStaff } from '@/server/tenancy';
import { placeOrder } from '@/server/orders';

/** A restaurant that passes every required check. */
async function restaurant(data: { status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED'; approvedAt: Date | null }) {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `o-${id}@example.test` } });
  const r = await prisma.restaurant.create({ data: { slug: `gl${id}`.toLowerCase(), name: `GL ${id}`, contactPhone: '+919000000000', ownerUserId: owner.id, ...data } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `b${id}`, line1: '1 Road', city: 'Pune', postalCode: '411001', latitude: 12.9, longitude: 77.6, serviceRadiusKm: 7, fssaiLicenseNumber: '10020042007183', fssaiExpiresOn: new Date('2099-01-31') } });
  await prisma.operatingHours.createMany({ data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ branchId: b.id, dayOfWeek, openMin: 0, closeMin: 1440 })) });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'All', slug: `c${id}` } });
  const dish = await prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name: 'Dosa', slug: `d${id}`, price: 200 } });
  return { id: r.id, slug: r.slug, ownerId: owner.id, branchId: b.id, dishId: dish.id };
}
type R = Awaited<ReturnType<typeof restaurant>>;

async function order(r: R) {
  const customer = await prisma.user.create({ data: { role: 'CUSTOMER', email: `c-${uid()}@example.test` } });
  const addressId = await mappedAddress(customer.id);
  return placeOrder({ branchId: r.branchId, customerId: customer.id, addressId, items: [{ menuItemId: r.dishId, quantity: 1 }], paymentMethod: PaymentMethod.COD });
}
/** What a customer can do with it: open the page, be found in lists, book a table, order. */
async function seenByCustomers(r: R) {
  h.user = null;
  return {
    page: await loadRestaurantPageData(r.slug).then(() => true, () => false),
    listed: (await prisma.restaurant.count({ where: { id: r.id, status: 'ACTIVE' } })) === 1,
    table: !!(await resolveBranchForSlug(r.slug)),
    order: await order(r).then(() => true, (e: Error) => { expect(e.message).toBe('This restaurant is not taking orders right now.'); return false; }),
  };
}
const OPEN = { page: true, listed: true, table: true, order: true };
const HIDDEN = { page: false, listed: false, table: false, order: false };
const post = (fn: typeof approve, id: string, body?: object) => fn(new NextRequest('http://x/', { method: 'POST', body: body && JSON.stringify(body) }), { params: Promise.resolve({ id }) });

it('a restaurant that is approved and open today stays open, though its owner never pressed Go live', async () => {
  const today = await restaurant({ status: 'ACTIVE', approvedAt: new Date('2026-10-25') });
  expect(await prisma.onboardingProgress.count({ where: { restaurantId: today.id } })).toBe(0);
  expect(await seenByCustomers(today)).toEqual(OPEN);
  const older = await restaurant({ status: 'ACTIVE', approvedAt: null }); // made before approvals were recorded
  expect(await seenByCustomers(older)).toEqual(OPEN);
});

it('a new one: hidden after approval, its owner can work and look, and Go live opens it', async () => {
  const r = await restaurant({ status: 'PENDING', approvedAt: null });
  h.user = { id: r.ownerId, role: 'ADMIN' };
  expect((await ownerGoLive(new NextRequest('http://x/', { method: 'POST' }))).status).toBe(403);
  await expect(loadRestaurantPageData(r.slug)).rejects.toThrow();

  expect((await post(approve, r.id)).status).toBe(200);
  expect(await seenByCustomers(r)).toEqual(HIDDEN);
  h.user = { id: r.ownerId, role: 'ADMIN' };
  expect(await phoneOrderStaff(r.id)).toMatchObject({ restaurantId: r.id });
  expect((await loadRestaurantPageData(r.slug)).branch.id).toBe(r.branchId);
  h.user = { id: (await restaurant({ status: 'ACTIVE', approvedAt: new Date() })).ownerId, role: 'ADMIN' };
  await expect(loadRestaurantPageData(r.slug)).rejects.toThrow(); // another restaurant's owner

  h.user = { id: r.ownerId, role: 'ADMIN' };
  expect((await ownerGoLive(new NextRequest('http://x/', { method: 'POST' }))).status).toBe(200);
  expect(await seenByCustomers(r)).toEqual(OPEN);
});

it('the main admin can press Go live too', async () => {
  const r = await restaurant({ status: 'PENDING', approvedAt: null });
  await post(approve, r.id);
  expect((await post(approve, r.id, { goLive: true })).status).toBe(200);
  expect(await seenByCustomers(r)).toEqual(OPEN);
});

it('Go live never opens a suspended, refused or unapproved restaurant', async () => {
  for (const data of [{ status: 'SUSPENDED', approvedAt: new Date() }, { status: 'REJECTED', approvedAt: null }, { status: 'PENDING', approvedAt: null }] as const) {
    const r = await restaurant(data);
    await goLive(r.id);
    expect((await prisma.restaurant.findUniqueOrThrow({ where: { id: r.id } })).status).toBe(data.status);
  }
});
