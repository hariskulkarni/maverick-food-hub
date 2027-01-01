/** Real-PostgreSQL proof: the delivery card of the restaurant page gives the terms of checkout, and an empty branch never replaces the menu. */
import { expect, it, vi } from 'vitest';

vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

import { loadRestaurantPageData } from '@/app/(customer)/r/[slug]/page-data';
import { POST as etaRoute } from '@/app/api/customer/delivery-eta/route';
import { makeAccount, prisma, uid } from './fixtures';

const eta = async (branchId: string, lat: number) =>
  (await etaRoute(new Request('http://x/', { method: 'POST', body: JSON.stringify({ branchId, lat, lng: 73.85 }) }) as never)).json();

it('takes fee, time and range from the zones, and from the branch only without zones', async () => {
  const { branch } = await makeAccount();
  await prisma.branch.update({ where: { id: branch.id }, data: { latitude: null, longitude: null } });
  expect((await eta(branch.id, 18.53)).error).toBe('branch_no_geo');
  await prisma.branch.update({ where: { id: branch.id }, data: { latitude: 18.52, longitude: 73.85, serviceRadiusKm: 0.1, baseDeliveryFee: 40 } });
  expect(await eta(branch.id, 18.53)).toMatchObject({ withinRadius: false, serviceRadiusKm: 0.1, breakdown: { prepMin: 18 } });
  await prisma.restaurantPrepStat.create({ data: { restaurantId: branch.restaurantId, hourBucket: -1, samples: 30, p50Min: 40, p60Min: 41.6, p90Min: 50 } });
  expect((await eta(branch.id, 18.53)).breakdown.prepMin).toBe(42);
  await prisma.deliveryZone.create({
    data: { branchId: branch.id, name: 'Near', type: 'CIRCLE', centerLat: 18.52, centerLng: 73.85, radiusKm: 3, feeBrackets: [{ minSubtotal: 0, charge: 3000 }], etaMinutes: 30 },
  });
  expect(await eta(branch.id, 18.53)).toMatchObject({ withinRadius: true, deliveryFee: 30, etaMin: 30 });
  expect(await eta(branch.id, 18.9)).toMatchObject({ withinRadius: false, serviceRadiusKm: null });
  await prisma.deliveryZone.create({ data: { branchId: branch.id, name: 'Pins', type: 'PINCODE', pincodes: ['411001'], feeBrackets: [{ minSubtotal: 0, charge: 0 }] } });
  expect((await eta(branch.id, 18.53)).error).toBe('branch_no_geo');
});

it('keeps the menu of a paused branch when the other branch has no dishes', async () => {
  const { branch, restaurant } = await makeAccount();
  await prisma.restaurant.update({ where: { id: restaurant.id }, data: { status: 'ACTIVE' } });
  const category = await prisma.category.create({ data: { branchId: branch.id, name: 'Main', slug: `c-${uid()}` } as any });
  await prisma.menuItem.create({ data: { branchId: branch.id, categoryId: category.id, slug: `d-${uid()}`, name: 'Dosa', price: 50 } as any });
  await prisma.branch.create({ data: { restaurantId: restaurant.id, name: 'Empty', slug: `b-${uid()}`, line1: 'x', city: 'Pune', postalCode: '411001' } });
  await prisma.branch.update({ where: { id: branch.id }, data: { isActive: false } });
  const page = await loadRestaurantPageData(restaurant.slug) as any;
  expect(page.branch.id).toBe(branch.id);
  expect(page.openStatus.isOpen).toBe(false);
});
