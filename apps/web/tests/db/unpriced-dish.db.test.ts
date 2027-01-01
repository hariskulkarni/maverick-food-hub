/** Real Postgres: a dish saved without a price cannot be ordered free, in the preview or the order. */
import { afterAll, expect, it, vi } from 'vitest';

vi.mock('@/server/auth', () => ({ auth: vi.fn(async () => null) }));
vi.mock('@/server/realtime', () => ({ publish: vi.fn() }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn(async () => undefined), email: vi.fn(async () => undefined) } }));
vi.mock('@/server/push/milestones', () => ({ pushOrderMilestone: vi.fn(async () => undefined) }));
vi.mock('@/server/push/staff-orders', () => ({ pushNewOrderToStaff: vi.fn(async () => undefined) }));
vi.mock('@/server/rider-push', () => ({ notifyRidersOfNewOrder: vi.fn(async () => undefined) }));
vi.mock('@/server/batch-dispatch', () => ({ maybeOfferAsBatch: vi.fn(async () => undefined) }));
vi.mock('@/server/operating-hours', () => ({ isBranchOpenAt: () => ({ isOpen: true, label: 'Open' }), isScheduledTimeInsideOpenWindow: () => true }));

import { hasPrice } from '@/lib/dish-price';
import { hasPriceWhere } from '@/server/category-availability';
import { quoteCart } from '@/server/checkout-quote';
import { prisma } from '@/server/db';
import { placeOrder } from '@/server/orders';
import { mappedAddress, uid } from './fixtures';

afterAll(() => prisma.$disconnect());

it('refused at ₹0, accepted once a priced size is chosen', async () => {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `up-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `up-${id}`, name: `UP ${id}`, status: 'ACTIVE', ownerUserId: owner.id } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `upb-${id}`, line1: 'x', city: 'y', postalCode: '560001', taxRatePct: 0, packagingFee: 0, baseDeliveryFee: 40, perKmDeliveryFee: 0, latitude: 12.9, longitude: 77.6 } });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'Mains', slug: `m-${id}` } });
  const dish = await prisma.menuItem.create({ data: { branchId: b.id, categoryId: c.id, name: 'Dal', slug: `dal-${id}`, price: 0 } });
  const customer = await prisma.user.create({ data: { role: 'CUSTOMER' } });
  const addressId = await mappedAddress(customer.id);
  const order = (items: object[]) => placeOrder({ branchId: b.id, customerId: customer.id, items, paymentMethod: 'COD', fulfillmentType: 'DELIVERY', addressId } as never);
  const plain = [{ menuItemId: dish.id, quantity: 1 }];

  await expect(order(plain)).rejects.toThrow('Dal has no price yet');
  expect(await quoteCart({ branchId: b.id, items: plain, fulfillmentType: 'DELIVERY' } as never)).toMatchObject({ error: expect.stringContaining('no price yet') });
  expect(await prisma.order.count({ where: { branchId: b.id } })).toBe(0);

  const size = await prisma.menuItemVariant.create({ data: { menuItemId: dish.id, name: 'Full', price: 200, isDefault: true } });
  const placed = await order([{ menuItemId: dish.id, quantity: 1, selectedVariantId: size.id }]);
  expect(Number(placed.order.subtotal)).toBe(200);
});

it('the database filter and hasPrice agree on which dishes have a price', async () => {
  const id = uid();
  const owner = await prisma.user.create({ data: { role: 'ADMIN', email: `upf-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `upf-${id}`, name: `UPF ${id}`, ownerUserId: owner.id } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `upfb-${id}`, line1: 'x', city: 'y', postalCode: '560001' } });
  const c = await prisma.category.create({ data: { branchId: b.id, name: 'Mains', slug: `m-${id}` } });
  const dish = (name: string, price: number, sizes: number[] = [], option?: { required: boolean; priceDelta: number }) => prisma.menuItem.create({ data: {
    branchId: b.id, categoryId: c.id, name, slug: `${name}-${id}`, price,
    variants: { create: sizes.map((s, i) => ({ name: `S${i}`, price: s })) },
    modifierGroups: { create: option ? [{ name: 'G', required: option.required, options: { create: [{ name: 'O', priceDelta: option.priceDelta }] } }] : [] },
  } });
  await dish('plain', 100);
  await dish('sized', 0, [0, 200]);
  await dish('built', 0, [], { required: true, priceDelta: 50 });
  await dish('zero', 0);
  await dish('zero-sizes', 100, [0, 0]);
  await dish('extra-only', 0, [], { required: false, priceDelta: 30 });
  const include = { variants: true, modifierGroups: { include: { options: true } } };
  const all = await prisma.menuItem.findMany({ where: { branchId: b.id }, include });
  const listed = await prisma.menuItem.findMany({ where: { branchId: b.id, ...hasPriceWhere }, select: { name: true } });
  expect(listed.map((d) => d.name).sort()).toEqual(['built', 'plain', 'sized']);
  expect(all.filter(hasPrice).map((d) => d.name).sort()).toEqual(['built', 'plain', 'sized']);
});
