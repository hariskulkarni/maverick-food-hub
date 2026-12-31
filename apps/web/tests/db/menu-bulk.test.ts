/** Bulk edit and bulk add of menu items on real Postgres. Only sign-in and the alert mail are stubbed. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64'); // fake test key
  process.env.NOVARYQ_INTEGRATION_ENABLED = 'true';
  return { restaurant: null as any, userId: '', alert: vi.fn(async (_: any) => {}) };
});
vi.mock('@/server/api-auth', () => ({ requireRestaurantAdminApi: async () => ({ user: { id: h.userId, role: 'ADMIN', name: 'Owner' } }) }));
vi.mock('@/server/tenancy', () => ({ requireRestaurant: async () => h.restaurant }));
vi.mock('@/server/alerts', () => ({ sendMenuToggleAlert: h.alert }));

import { POST as bulkEdit } from '@/app/api/admin/menu/items/bulk/route';
import { POST as bulkAdd } from '@/app/api/admin/menu/items/bulk-add/route';
import { changedPrice, type PriceChange } from '@/lib/bulk-price';
import { saveConfig } from '@/server/integrations';
import { makeAccount, prisma, uid } from './fixtures';

const req = (body: unknown) => ({ json: async () => body }) as any;
const edit = (ids: string[], patch: object) => bulkEdit(req({ ids, patch }));

let branchId = '';
let categoryId = '';
let plain = ''; // no sizes, 100
let sized = ''; // 200, sizes 120 and 200.50

const makeCategory = async (name: string, branch = branchId) =>
  (await prisma.category.create({ data: { branchId: branch, name, slug: `c-${uid()}` } })).id;
const prices = async () => {
  const rows = await prisma.menuItem.findMany({ where: { id: { in: [plain, sized] } }, include: { variants: { orderBy: { sortOrder: 'asc' } } } });
  const by = (id: string) => rows.find((r) => r.id === id)!;
  return { plain: Number(by(plain).price), sized: Number(by(sized).price), sizes: by(sized).variants.map((v) => Number(v.price)) };
};
const lastAudit = (action: string) => prisma.auditLog.findFirst({ where: { action, restaurantId: h.restaurant.id }, orderBy: { createdAt: 'desc' } });

beforeEach(async () => {
  h.alert.mockClear();
  const acc = await makeAccount();
  h.restaurant = acc.restaurant;
  h.userId = acc.restaurant.ownerUserId!;
  branchId = acc.branch.id;
  categoryId = await makeCategory('Starters');
  plain = (await prisma.menuItem.create({ data: { branchId, categoryId, name: 'Dosa', slug: 'dosa', price: 100, sortOrder: 3 } })).id;
  sized = (await prisma.menuItem.create({
    data: {
      branchId, categoryId, name: 'Biryani', slug: 'biryani', price: 200, sortOrder: 7,
      variants: { create: [{ name: 'Half', price: 120, sortOrder: 0 }, { name: 'Full', price: 200.5, sortOrder: 1 }] },
      modifierGroups: { create: { name: 'Extras', options: { create: { name: 'Raita', priceDelta: 30 } } } },
    },
  })).id;
});
afterAll(() => prisma.$disconnect());

describe('bulk edit', () => {
  it('add and percent change base prices and every size, not add-ons; the audit holds both prices', async () => {
    const before = (await prisma.menuItem.findUniqueOrThrow({ where: { id: plain } })).updatedAt;
    const r = await edit([plain, sized], { price: { mode: 'percent', value: 12.5 } });
    expect(await r.json()).toEqual({ count: 2, sizes: 2 });
    expect(await prices()).toEqual({ plain: 112.5, sized: 225, sizes: [135, 225.56] });
    const option = await prisma.modifierOption.findFirstOrThrow({ where: { group: { menuItemId: sized } } });
    expect(Number(option.priceDelta)).toBe(30);
    const after = (await prisma.menuItem.findUniqueOrThrow({ where: { id: plain } })).updatedAt;
    expect(after.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(after.getTime() - before.getTime()).toBeLessThan(60_000); // UTC, whatever the session time zone

    const log = (await lastAudit('menu.bulk_toggle')) as any;
    expect(log.before.prices).toEqual({ [plain]: 100, [sized]: 200 });
    expect(Object.values(log.before.sizePrices).sort()).toEqual([120, 200.5]);
    expect(log.after).toMatchObject({ count: 2, patch: { price: { mode: 'percent', value: 12.5 } }, prices: { [plain]: 112.5, [sized]: 225 } });
  });

  it('set changes only the base price', async () => {
    expect(await (await edit([plain, sized], { price: { mode: 'set', value: 150 } })).json()).toEqual({ count: 2, sizes: 0 });
    expect(await prices()).toEqual({ plain: 150, sized: 150, sizes: [120, 200.5] });
  });

  it('stores exactly what changedPrice says', async () => {
    const changes: PriceChange[] = [{ mode: 'percent', value: 7.3 }, { mode: 'add', value: 0.35 }, { mode: 'percent', value: -3.33, roundTo: 5 }];
    for (const change of changes) {
      const p = await prices();
      expect((await edit([plain, sized], { price: change })).status).toBe(200);
      expect(await prices()).toEqual({ plain: changedPrice(p.plain, change), sized: changedPrice(p.sized, change), sizes: p.sizes.map((x) => changedPrice(x, change)) });
    }
  });

  it('one size below 0 stops the whole change and names the dish', async () => {
    const r = await edit([plain, sized], { isVeg: false, price: { mode: 'add', value: -130 } });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/below ₹0 for .*Biryani/);
    // Base prices would stay above 0 here; only the Half size would not.
    await prisma.menuItem.update({ where: { id: plain }, data: { price: 500 } });
    const only = await edit([plain, sized], { isVeg: false, price: { mode: 'add', value: -130 } });
    expect((await only.json()).error).toBe('The new price would be below ₹0 for Biryani. Nothing was changed.');
    expect(await prices()).toEqual({ plain: 500, sized: 200, sizes: [120, 200.5] });
    expect(await prisma.menuItem.count({ where: { branchId, isVeg: false } })).toBe(0);
  });

  it('two changes at once are both kept, on items and sizes', async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => edit(i % 2 ? [plain, sized] : [sized, plain], { price: { mode: 'add', value: 10 } })));
    expect(rs.map((r) => r.status)).toEqual(Array(6).fill(200));
    expect(await prices()).toEqual({ plain: 160, sized: 260, sizes: [180, 260.5] });
  });

  it('moves items to a category of the same branch only; a refused move writes nothing', async () => {
    const mains = await makeCategory('Mains');
    expect(await (await edit([plain, sized], { categoryId: mains, spicyLevel: 2, prepTimeMin: 25 })).json()).toEqual({ count: 2, sizes: 0 });
    expect(await prisma.menuItem.count({ where: { categoryId: mains, spicyLevel: 2, prepTimeMin: 25 } })).toBe(2);

    const other = await prisma.branch.create({ data: { restaurantId: h.restaurant.id, name: 'Two', slug: `b-${uid()}`, line1: 'x', city: 'Pune', postalCode: '411001' } });
    const elsewhere = await makeCategory('Mains', other.id);
    expect((await edit([plain, sized], { categoryId: elsewhere, price: { mode: 'add', value: 10 } })).status).toBe(404);
    expect((await prices()).plain).toBe(100);
    expect(await prisma.menuItem.count({ where: { categoryId: mains } })).toBe(2);
  });

  it('the availability alert counts only the items that flipped', async () => {
    await prisma.menuItem.update({ where: { id: plain }, data: { isAvailable: false } });
    await edit([plain, sized], { isAvailable: false });
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.alert.mock.calls[0][0]).toMatchObject({ kind: 'bulk', branchName: 'Main', newStatus: '1 item disabled' });
    await edit([plain, sized], { isAvailable: false });
    expect(h.alert).toHaveBeenCalledTimes(1);
  });

  it('a Novaryq-linked item refuses a price change unless the override is on', async () => {
    const config = { baseUrl: 'https://in.novaryq.example', clientId: 'c', secret: 's', webhookSecret: 'w', enabled: 'true', pushOn: 'RECEIVED', menuMaster: 'true' };
    await saveConfig(h.restaurant.id, 'NOVARYQ', { ...config, allowPriceOverride: 'false' });
    await prisma.novaryqItemLink.create({ data: { restaurantId: h.restaurant.id, menuItemId: plain, novaryqItemCode: uid() } });
    const up = { price: { mode: 'add', value: 10 } };
    const r = await edit([plain, sized], up);
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ code: 'novaryq/managed', fields: ['price'] });
    expect(await prices()).toEqual({ plain: 100, sized: 200, sizes: [120, 200.5] });
    expect((await edit([plain, sized], { isVeg: false })).status).toBe(200);
    expect((await edit([sized], up)).status).toBe(200);
    await saveConfig(h.restaurant.id, 'NOVARYQ', { ...config, allowPriceOverride: 'true' });
    expect((await edit([plain], up)).status).toBe(200);
    expect((await prices()).plain).toBe(110);
  });
});

describe('bulk add', () => {
  const add = (items: object[]) => bulkAdd(req({ branchId, categoryId, items: items.map((i) => ({ price: 50, isVeg: true, ...i })) }));
  const added = () => prisma.menuItem.findMany({ where: { branchId, id: { notIn: [plain, sized] } }, orderBy: { sortOrder: 'asc' } });

  it('adds in order after the last dish, with a slug of its own for every name', async () => {
    const r = await add([{ name: '  दोसा ' }, { name: 'ఇడ్లీ', isVeg: false, description: ' Soft ' }, { name: 'Dosa!', price: 99.5 }, { name: 'Vada' }]);
    expect(await r.json()).toEqual({ count: 4 });
    expect((await added()).map((i) => [i.name, i.slug, i.sortOrder, i.isVeg, i.description, Number(i.price)])).toEqual([
      ['दोसा', 'item', 8, true, null, 50],
      ['ఇడ్లీ', 'item-2', 9, false, 'Soft', 50],
      ['Dosa!', 'dosa-2', 10, true, null, 99.5],
      ['Vada', 'vada', 11, true, null, 50],
    ]);
    expect((await lastAudit('menu.bulk_add'))?.after).toMatchObject({ count: 4, categoryId });
  });

  it('refuses names already in the branch or repeated in the list, and writes nothing', async () => {
    const r = await add([{ name: ' DOSA' }, { name: 'Vada' }, { name: 'vada ' }, { name: 'VADA' }, { name: 'Idli' }]);
    expect(r.status).toBe(409);
    expect((await r.json()).duplicates.map((d: string) => d.toLowerCase())).toEqual(['dosa', 'vada']);
    expect(await added()).toEqual([]);
  });

  it('the same list sent twice at once is added once', async () => {
    const rs = await Promise.all([1, 2].map(() => add([{ name: 'दोसा' }, { name: 'Vada' }])));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await added()).toHaveLength(2);
  });
});
