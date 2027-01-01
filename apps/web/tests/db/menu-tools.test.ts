/** Import, undo, copy, merge and photos on real Postgres, through the routes. Only the sign-in is stubbed. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64'); // fake test key
  process.env.NOVARYQ_INTEGRATION_ENABLED = 'true';
  return { session: null as any, active: '' };
});
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: h.active }) }), headers: async () => new Headers() }));
vi.mock('@/server/alerts', () => ({ sendMenuToggleAlert: async () => {} }));

import { NextRequest } from 'next/server';
import { GET as addonList, POST as addons } from '@/app/api/admin/menu/addons/route';
import { PATCH as patchCategory } from '@/app/api/admin/menu/categories/[id]/route';
import { POST as merge } from '@/app/api/admin/menu/categories/[id]/merge/route';
import { GET as copyTargets, POST as copy } from '@/app/api/admin/menu/copy/route';
import { POST as duplicate } from '@/app/api/admin/menu/duplicate/route';
import { GET as exportMenu } from '@/app/api/admin/menu/export/route';
import { GET as history } from '@/app/api/admin/menu/history/route';
import { GET as undoPreview, POST as undo } from '@/app/api/admin/menu/history/[id]/route';
import { POST as apply } from '@/app/api/admin/menu/import/apply/route';
import { POST as upload } from '@/app/api/admin/menu/import/route';
import { DELETE as bulkDelete, POST as bulkEdit } from '@/app/api/admin/menu/items/bulk/route';
import { POST as photos } from '@/app/api/admin/menu/photos/route';
import { PATCH as reorder } from '@/app/api/admin/storefront/categories/route';
import { saveConfig } from '@/server/integrations';
import { KEEP_SNAPSHOTS } from '@/server/menu-history';
import { makeAccount as pendingAccount, prisma, uid } from './fixtures';

const makeAccount = async () => {
  const a = await pendingAccount();
  await prisma.restaurant.update({ where: { id: a.restaurant.id }, data: { status: 'ACTIVE' } });
  return a;
};

const url = 'http://localhost:3000/api/admin/menu/x';
const post = (body: unknown, method = 'POST') => new NextRequest(url, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const get = (query = '') => new NextRequest(`${url}?${query}`);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = async (r: Response, status = 200) => { const body = await r.json(); expect(r.status, JSON.stringify(body)).toBe(status); return body; };

let acc: Awaited<ReturnType<typeof makeAccount>>;
let branchId = '';
let starters = '';
let mains = '';
let tikka = ''; // sizes and an add-on
let samosa = '';

const category = async (name: string, sortOrder: number, branch = branchId) => (await prisma.category.create({ data: { branchId: branch, name, slug: `c-${uid()}`, sortOrder } })).id;
const item = async (categoryId: string, name: string, data: object = {}, branch = branchId) =>
  (await prisma.menuItem.create({ data: { branchId: branch, categoryId, name, slug: `i-${uid()}`, price: 100, ...data } })).id;
const dish = (id: string) => prisma.menuItem.findUniqueOrThrow({ where: { id } });
const run = async (rows: object[], extra: object = {}, status = 200) => json(await apply(post({ branchId, file: { items: rows }, ...extra })), status);
const latest = async (branch = branchId) => (await prisma.menuSnapshot.findFirstOrThrow({ where: { branchId: branch }, orderBy: { createdAt: 'desc' } })).id;
const undoLatest = async (editedCount = 0, status = 200) => json(await undo(post({ branchId, editedCount }), ctx(await latest())), status);
const order = (menuItemId: string) => prisma.order.create({
  data: { code: `ORD-${uid()}`, branchId, customerId: acc.customer.id, status: 'DELIVERED', subtotal: 100, total: 100, paymentMethod: 'COD', items: { create: { menuItemId, name: 'Dish', quantity: 1, unitPrice: 100 } } },
});
const signIn = (userId: string, restaurantId: string) => { h.session = { user: { id: userId, role: 'ADMIN', name: 'Owner' } }; h.active = restaurantId; };

beforeEach(async () => {
  acc = await makeAccount();
  branchId = acc.branch.id;
  signIn(acc.restaurant.ownerUserId!, acc.restaurant.id);
  starters = await category('Starters', 1);
  mains = await category('Mains', 2);
  tikka = await item(starters, 'Paneer Tikka', {
    description: 'Smoky', isVeg: false, spicyLevel: 2, prepTimeMin: 35, sortOrder: 1,
    variants: { create: [{ name: 'Half', price: 60, sortOrder: 0 }, { name: 'Full', price: 100, sortOrder: 1 }] },
    modifierGroups: { create: { name: 'Extras', options: { create: { name: 'Raita', priceDelta: 30 } } } },
  });
  samosa = await item(starters, 'Samosa', { sortOrder: 2 });
});
afterAll(() => prisma.$disconnect());

describe('import', () => {
  it('a downloaded workbook uploaded unchanged changes nothing and leaves no history', async () => {
    const file = await exportMenu(get(`branchId=${branchId}`));
    const form = new FormData();
    form.append('file', new File([await file.arrayBuffer()], 'menu.xlsx'));
    form.append('branchId', branchId);
    const parsed = await json(await upload(new NextRequest(url, { method: 'POST', body: form })));
    expect(await json(await apply(post({ branchId, file: parsed.file, want: 'preview' })))).toMatchObject({ entries: [], problems: [], unchanged: [{}, {}] });
    expect(await json(await apply(post({ branchId, file: parsed.file })))).toMatchObject({ created: 0, updated: 0, unchanged: 2 });
    expect(await prisma.menuSnapshot.count({ where: { branchId } })).toBe(0);
  });

  it('sizes and add-ons keep their IDs, and the same file twice adds nothing twice', async () => {
    const before = { sizes: await prisma.menuItemVariant.findMany({ where: { menuItemId: tikka } }), option: await prisma.modifierOption.findFirstOrThrow({ where: { group: { menuItemId: tikka } } }) };
    const file = {
      items: [{ category: 'Starters', name: 'Pakoda', price: 80, isVeg: true }, { category: 'Starters', name: 'Egg Roll', price: 80, problems: ['Veg must be Veg or Non-Veg, not "Egg"'] }],
      sizes: [{ category: 'Starters', name: 'Paneer Tikka', size: 'Half', price: 75 }, { category: 'Starters', name: 'Pakoda', size: 'Plate', price: 80 }],
      options: [{ category: 'Starters', name: 'Paneer Tikka', group: 'Extras', option: 'Raita', priceDelta: 35 }],
    };
    const result = { created: 1, updated: 1, skipped: 1 };
    expect(await json(await apply(post({ branchId, file })))).toMatchObject(result);
    expect(await json(await apply(post({ branchId, file })))).toMatchObject({ created: 0, updated: 0, skipped: 1 });
    expect(await prisma.menuItem.count({ where: { branchId } })).toBe(3);
    const sizes = await prisma.menuItemVariant.findMany({ where: { menuItemId: tikka }, orderBy: { sortOrder: 'asc' } });
    expect(sizes.map((s) => [s.id, Number(s.price)])).toEqual([[before.sizes.find((s) => s.name === 'Half')!.id, 75], [before.sizes.find((s) => s.name === 'Full')!.id, 100]]);
    expect(Number((await prisma.modifierOption.findUniqueOrThrow({ where: { id: before.option.id } })).priceDelta)).toBe(35);
  });

  it('refuses the IDs and the branch of another restaurant', async () => {
    const other = await makeAccount();
    const theirCategory = await category('Theirs', 1, other.branch.id);
    const theirs = await item(theirCategory, 'Secret', {}, other.branch.id);
    const preview = await run([{ id: theirs, name: 'Hacked', price: 1 }], { want: 'preview' });
    expect(preview.problems[0].reasons).toEqual(['This ID is not on this menu. Empty the ID cell to add it as new']);
    expect(await run([{ id: theirs, name: 'Hacked', price: 1 }])).toMatchObject({ created: 0, updated: 0, skipped: 1 });
    await run([{ name: 'X', price: 1, isVeg: true }], { into: { categoryId: theirCategory } }, 404);
    expect((await dish(theirs)).name).toBe('Secret');
    await json(await apply(post({ branchId: other.branch.id, file: { items: [{ name: 'X' }] } })), 404);
    await json(await photos(post({ branchId, photos: [{ itemId: theirs, url: '/uploads/x.jpg' }] })), 404);
    await json(await merge(post({ branchId, intoId: theirCategory }), ctx(starters)), 404);
  });

  it('replace switches off only in the chosen category, and only after the right count is confirmed', async () => {
    const dal = await item(mains, 'Dal Fry');
    const replace = { mode: 'replace', categoryIds: [starters] };
    const rows = [{ category: 'Starters', name: 'Samosa', price: 30 }];
    expect((await run(rows, { ...replace, want: 'preview' })).off).toBe(1);
    await run(rows, replace, 409);
    await run(rows, { ...replace, confirmOff: 2 }, 409);
    expect(Number((await dish(samosa)).price)).toBe(100);
    expect(await run(rows, { ...replace, confirmOff: 1 })).toMatchObject({ updated: 1, switchedOff: 1 });
    expect([(await dish(tikka)).isAvailable, (await dish(samosa)).isAvailable, (await dish(dal)).isAvailable]).toEqual([false, true, true]);
  });

  it('into a new category: a preview makes nothing, saving makes both', async () => {
    const rows = [{ name: 'Kulfi', price: 50, isVeg: true }];
    const into = { newCategory: 'Desserts' };
    expect((await run(rows, { into, want: 'preview' })).entries).toHaveLength(2);
    expect(await prisma.category.count({ where: { branchId } })).toBe(2);
    expect(await run(rows, { into })).toMatchObject({ created: 1, categoriesCreated: 1 });
    expect((await prisma.menuItem.findFirstOrThrow({ where: { branchId, name: 'Kulfi' }, include: { category: true } })).category.name).toBe('Desserts');
  });

  it('into a category: the same name elsewhere is added or moved', async () => {
    expect(await run([{ name: 'Samosa', price: 40, isVeg: true }], { into: { categoryId: mains }, answers: { 'd:0': 'new' } })).toMatchObject({ created: 1 });
    expect((await dish(samosa)).categoryId).toBe(starters);
    expect(await run([{ name: 'Paneer Tikka' }], { into: { categoryId: mains }, answers: { 'd:0': tikka } })).toMatchObject({ created: 0, updated: 1 });
    expect((await dish(tikka)).categoryId).toBe(mains);
  });
});

describe('uncertain rows', () => {
  const preview = (rows: object[], extra: object = {}) => run(rows, { want: 'preview', ...extra });

  it('nothing is saved while a row waits; the answer decides where it goes, and one undo takes all of it back', async () => {
    const rows = [{ category: 'Starter', name: 'Samosa', price: 120 }, { category: 'Starter', name: 'Kachori', price: 40, isVeg: true }, { category: 'Mains', name: 'Dal Fry', price: 90, isVeg: true }];
    const first = await preview(rows);
    expect(first.branch).toMatchObject({ id: branchId });
    expect(first.questions).toMatchObject([{ key: 'c:starter', kind: 'category', options: [{ value: starters, name: 'Starters' }, { value: 'new' }, { value: 'skip' }] }]);
    expect(await run(rows, {}, 409)).toMatchObject({ reason: 'questions' });
    expect(await prisma.menuItem.count({ where: { branchId } })).toBe(2);

    const answers = { 'c:starter': starters };
    const second = await preview(rows, { answers });
    expect(second.entries.map((e: any) => [e.kind, e.category, e.name, e.why])).toEqual([['changed', 'Starters', 'Samosa', 'name'], ['new', 'Starters', 'Kachori', 'new'], ['new', 'Mains', 'Dal Fry', 'new']]);
    expect(await run(rows, { answers, check: second.check })).toMatchObject({ created: 2, updated: 1, categoriesCreated: 0 });
    expect(await prisma.category.count({ where: { branchId } })).toBe(2);
    await undoLatest();
    expect(await prisma.menuItem.count({ where: { branchId } })).toBe(2);
    expect(Number((await dish(samosa)).price)).toBe(100);
  });

  it('an answer that names another branch or restaurant is not taken', async () => {
    const other = await makeAccount();
    const theirs = await category('Starters', 1, other.branch.id);
    const theirDish = await item(theirs, 'Samosa', {}, other.branch.id);
    for (const [rows, answers] of [
      [[{ category: 'Starter', name: 'Kachori', price: 40, isVeg: true }], { 'c:starter': theirs }],
      [[{ category: 'Starters', name: 'Samossa', price: 40, isVeg: true }], { 'd:0': theirDish }],
    ] as const) {
      const seen = await preview([...rows], { answers });
      expect(seen.questions).toHaveLength(1);
      expect(seen.questions[0].answer).toBeUndefined();
      expect(await run([...rows], { answers }, 409)).toMatchObject({ reason: 'questions' });
    }
    expect(Number((await dish(theirDish)).price)).toBe(100);
    expect(await prisma.menuItem.count({ where: { categoryId: theirs } })).toBe(1);
  });

  it('a menu that changed after the preview is not overwritten', async () => {
    const rows = [{ category: 'Starters', name: 'Samosa', price: 120 }];
    const { check } = await preview(rows);
    await prisma.menuItem.update({ where: { id: samosa }, data: { price: 150 } });
    expect(await run(rows, { check }, 409)).toMatchObject({ reason: 'preview_changed' });
    expect(Number((await dish(samosa)).price)).toBe(150);
  });
});

describe('undo', () => {
  it('an import: old values return, new dishes go, and one with an order is switched off', async () => {
    await run([{ category: 'Starters', name: 'Samosa', price: 30, spicyLevel: 3 }, { category: 'New', name: 'Kulfi', price: 50, isVeg: true }, { category: 'Newer', name: 'Lassi', price: 60, isVeg: true }]);
    const kulfi = (await prisma.menuItem.findFirstOrThrow({ where: { branchId, name: 'Kulfi' } })).id;
    await order(kulfi);
    const list = await json(await history(get(`branchId=${branchId}`)));
    expect(list.changes).toMatchObject([{ summary: 'Imported a file: 2 new, 1 changed' }]);
    const preview = await json(await undoPreview(get(`branchId=${branchId}`), ctx(list.changes[0].id)));
    expect(preview.entries.map((e: any) => [e.kind, e.name]).sort()).toEqual([['changed', 'Samosa'], ['off', 'Kulfi'], ['removed', 'Lassi'], ['removed', 'Newer']]);
    await undoLatest();
    expect(await dish(samosa)).toMatchObject({ spicyLevel: 0 });
    expect(Number((await dish(samosa)).price)).toBe(100);
    expect(await dish(kulfi)).toMatchObject({ isAvailable: false });
    expect((await prisma.category.findMany({ where: { branchId }, orderBy: { name: 'asc' } })).map((c) => c.name)).toEqual(['Mains', 'New', 'Starters']);
  });

  it('a bulk edit: keeps other later edits, warns about the same field, and can be undone itself', async () => {
    await json(await bulkEdit(post({ ids: [tikka, samosa], patch: { price: { mode: 'percent', value: 50 }, categoryId: mains } })));
    await prisma.menuItem.update({ where: { id: samosa }, data: { price: 7, description: 'Later' } });
    await undoLatest(0, 409); // the later price was not shown to the person
    await undoLatest(1);
    expect(await dish(samosa)).toMatchObject({ categoryId: starters, description: 'Later' });
    expect(Number((await dish(samosa)).price)).toBe(100);
    expect((await prisma.menuItemVariant.findMany({ where: { menuItemId: tikka }, orderBy: { sortOrder: 'asc' } })).map((s) => Number(s.price))).toEqual([60, 100]);
    await undoLatest();
    expect((await dish(tikka)).categoryId).toBe(mains);
  });

  it('a bulk delete: dishes that had orders return with the same ID, sizes and add-ons', async () => {
    const o = await order(tikka);
    await json(await bulkDelete(post({ ids: [tikka, samosa] }, 'DELETE')));
    expect(await prisma.menuItem.count({ where: { branchId } })).toBe(0);
    await undoLatest();
    const back = await prisma.menuItem.findUniqueOrThrow({ where: { id: tikka }, include: { variants: true, modifierGroups: { include: { options: true } } } });
    expect([back.name, back.variants.length, back.modifierGroups[0]!.options.length]).toEqual(['Paneer Tikka', 2, 1]);
    expect(await prisma.orderItem.count({ where: { orderId: o.id } })).toBe(1);
  });

  it('keeps the last 20 of each branch and nothing older than 30 days', async () => {
    await prisma.menuSnapshot.create({ data: { branchId, action: 'edit', summary: 'old', data: [], createdAt: new Date(Date.now() - 31 * 86_400_000) } });
    for (let i = 0; i < KEEP_SNAPSHOTS + 2; i++) await json(await reorder(post({ items: [{ id: starters, sortOrder: i + 10 }] }, 'PATCH')));
    const kept = await prisma.menuSnapshot.findMany({ where: { branchId } });
    expect(kept).toHaveLength(KEEP_SNAPSHOTS);
    expect(kept.some((s) => s.summary === 'old')).toBe(false);
    expect((await prisma.category.findUniqueOrThrow({ where: { id: starters } })).isActive).toBe(true);
  });

  it('is not open to another restaurant', async () => {
    await json(await duplicate(post({ branchId, itemId: samosa })));
    const id = await latest();
    const other = await makeAccount();
    signIn(other.restaurant.ownerUserId!, other.restaurant.id);
    await json(await undo(post({ branchId, editedCount: 0 }), ctx(id)), 404);
    await json(await undo(post({ branchId: other.branch.id, editedCount: 0 }), ctx(id)), 404);
  });
});

describe('copy to other outlets', () => {
  it('only where the person is an admin of an approved restaurant', async () => {
    const kitchen = await makeAccount();
    const pending = await makeAccount();
    const stranger = await makeAccount();
    const user = h.session.user.id;
    await prisma.restaurantUser.create({ data: { userId: user, restaurantId: kitchen.restaurant.id, role: 'KITCHEN' } });
    await prisma.restaurantUser.create({ data: { userId: user, restaurantId: pending.restaurant.id, role: 'ADMIN' } });
    await prisma.restaurant.update({ where: { id: pending.restaurant.id }, data: { status: 'PENDING' } });
    expect((await json(await copyTargets(get(`branchId=${branchId}`)))).targets).toEqual([]);
    for (const t of [kitchen, pending, stranger]) {
      await json(await copy(post({ branchId, targets: [t.branch.id], prices: true, availability: true })), 404);
      expect(await prisma.menuItem.count({ where: { branchId: t.branch.id } })).toBe(0);
    }
  });

  it('copies dishes with sizes and add-ons, and the outlet can undo it', async () => {
    const outlet = await makeAccount();
    await prisma.restaurantUser.create({ data: { userId: h.session.user.id, restaurantId: outlet.restaurant.id, role: 'ADMIN' } });
    const body = { branchId, targets: [outlet.branch.id], prices: true, availability: false };
    expect((await json(await copy(post({ ...body, preview: true })))).targets[0].entries).toHaveLength(4);
    expect(await prisma.menuItem.count({ where: { branchId: outlet.branch.id } })).toBe(0);
    expect(await json(await copy(post(body)))).toEqual({ targets: 1, changed: 1 });
    expect(await prisma.menuItem.count({ where: { branchId: outlet.branch.id } })).toBe(2);
    expect(await prisma.menuItemVariant.count({ where: { menuItem: { branchId: outlet.branch.id } } })).toBe(2);
    h.active = outlet.restaurant.id;
    await json(await undo(post({ branchId: outlet.branch.id, editedCount: 0 }), ctx(await latest(outlet.branch.id))));
    expect(await prisma.category.count({ where: { branchId: outlet.branch.id } })).toBe(0);
  });
});

describe('categories', () => {
  it('merge keeps dishes of the same name, is refused while an offer uses it, and can be undone', async () => {
    await item(mains, 'samosa', { sortOrder: 5 });
    const rule = await prisma.happyHourRule.create({ data: { restaurantId: acc.restaurant.id, name: 'Evening', scope: 'CATEGORY', categoryId: starters, discountType: 'PERCENTAGE', percentOff: 10 } });
    await json(await merge(post({ branchId, intoId: mains }), ctx(starters)), 409);
    await prisma.happyHourRule.delete({ where: { id: rule.id } });
    expect(await json(await merge(post({ branchId, intoId: mains, preview: true }), ctx(starters)))).toEqual({ dishes: 2, same: [{ name: 'Samosa', newName: 'Samosa (Starters)' }] });
    expect(await json(await merge(post({ branchId, intoId: mains }), ctx(starters)))).toEqual({ count: 2 });
    expect(await dish(samosa)).toMatchObject({ categoryId: mains, name: 'Samosa (Starters)', isAvailable: true });
    expect(await prisma.category.count({ where: { branchId } })).toBe(1);
    await undoLatest();
    expect(await dish(samosa)).toMatchObject({ categoryId: starters, name: 'Samosa' });
  });

  it('rename: a taken name points to merge; the photo can be emptied', async () => {
    await json(await patchCategory(post({ name: 'mains' }, 'PATCH'), ctx(starters)), 409);
    await json(await patchCategory(post({ name: 'Small plates', imageUrl: '/uploads/a.jpg' }, 'PATCH'), ctx(starters)));
    await json(await patchCategory(post({ imageUrl: '' }, 'PATCH'), ctx(starters)));
    expect(await prisma.category.findUniqueOrThrow({ where: { id: starters } })).toMatchObject({ name: 'Small plates', imageUrl: null });
  });
});

it('photos are saved together and undone together', async () => {
  await json(await photos(post({ branchId, photos: [{ itemId: tikka, url: '/uploads/1.jpg' }, { itemId: samosa, url: '/uploads/2.jpg' }] })));
  expect((await dish(samosa)).imageUrl).toBe('/uploads/2.jpg');
  await undoLatest();
  expect((await dish(tikka)).imageUrl).toBeNull();
});

it('while Novaryq is the menu master: no import, no rename of a linked category, and undo leaves its fields', async () => {
  await json(await bulkEdit(post({ ids: [samosa], patch: { price: { mode: 'set', value: 150 }, spicyLevel: 3 } })));
  await saveConfig(acc.restaurant.id, 'NOVARYQ', { baseUrl: 'https://in.novaryq.example', clientId: 'c', secret: 's', webhookSecret: 'w', enabled: 'true', pushOn: 'RECEIVED', menuMaster: 'true', allowPriceOverride: 'false' });
  await prisma.novaryqItemLink.create({ data: { restaurantId: acc.restaurant.id, menuItemId: samosa, novaryqItemCode: 'N1' } });
  await run([{ category: 'Starters', name: 'Samosa', price: 1 }], {}, 409);
  await json(await patchCategory(post({ name: 'Other' }, 'PATCH'), ctx(starters)), 409);
  await json(await merge(post({ branchId, intoId: mains }), ctx(starters)), 409);
  await undoLatest();
  expect(Number((await dish(samosa)).price)).toBe(150);
  expect((await dish(samosa)).spicyLevel).toBe(0);
});

describe('add-ons for many dishes', () => {
  const cheese = { name: 'Extras', required: false, minSelect: 0, maxSelect: 2, options: [{ name: 'Extra cheese', priceDelta: 40, isDefault: false }, { name: 'raita', priceDelta: 35, isDefault: false }] };
  const save = (extra: object = {}, status = 200) => addons(post({ branchId, action: 'save', group: cheese, same: 'update', itemIds: [tikka, samosa], ...extra })).then((r) => json(r, status));
  const groups = (menuItemId: string) => prisma.modifierGroup.findMany({ where: { menuItemId }, orderBy: { sortOrder: 'asc' }, include: { options: { orderBy: { sortOrder: 'asc' } } } });
  const list = async (id: string) => (await groups(id)).map((g) => `${g.name} ${g.maxSelect}: ${g.options.map((o) => `${o.name} ${Number(o.priceDelta)}`).join(', ')}`);

  it('previews without saving, then adds, matches by name, keeps ids, and undoes in one step', async () => {
    const [before] = await groups(tikka);
    const { entries } = await save({ preview: true });
    expect(entries.map((e: { name: string }) => e.name).sort()).toEqual(['Paneer Tikka', 'Samosa']);
    expect(await list(samosa)).toEqual([]);

    expect(await save()).toEqual({ count: 2 });
    expect(await list(samosa)).toEqual(['Extras 2: Extra cheese 40, raita 35']);
    const [after] = await groups(tikka);
    expect(after!.id).toBe(before!.id);
    expect(after!.options.map((o) => [o.name, Number(o.priceDelta)])).toEqual([['raita', 35], ['Extra cheese', 40]]);
    expect(after!.options[0]!.id).toBe(before!.options[0]!.id);
    expect(await save()).toEqual({ count: 0 }); // the same again changes nothing

    await undoLatest();
    expect(await list(samosa)).toEqual([]);
    expect(await list(tikka)).toEqual(['Extras 1: Raita 30']);
  });

  it('update keeps other options, replace removes them, skip leaves the dish alone', async () => {
    const group = { ...cheese, options: [cheese.options[0]!] };
    await save({ group, same: 'skip' });
    expect([await list(tikka), await list(samosa)]).toEqual([['Extras 1: Raita 30'], ['Extras 2: Extra cheese 40']]);
    await save({ group });
    expect(await list(tikka)).toEqual(['Extras 2: Raita 30, Extra cheese 40']);
    await save({ group, same: 'replace' });
    expect(await list(tikka)).toEqual(['Extras 2: Extra cheese 40']);
  });

  it('removes a group by name from the chosen dishes only, and lists what is in use', async () => {
    await save();
    const { groups: known } = await json(await addonList(get(`branchId=${branchId}`)));
    expect(known.flatMap((g: { itemIds: string[] }) => g.itemIds).sort()).toEqual([tikka, samosa].sort());
    expect(await json(await addons(post({ branchId, action: 'remove', name: 'EXTRAS', itemIds: [samosa] })))).toEqual({ count: 1 });
    expect([(await groups(samosa)).length, (await groups(tikka)).length]).toEqual([0, 1]);
  });

  it('refuses rules no customer could meet, and dishes of anyone else', async () => {
    for (const bad of [{ minSelect: 3, maxSelect: 2 }, { minSelect: 3, maxSelect: 5 }, { options: [cheese.options[0], { ...cheese.options[0], name: 'EXTRA CHEESE' }] }, { options: [] }, { maxSelect: 1, options: cheese.options.map((o) => ({ ...o, isDefault: true })) }]) {
      await save({ group: { ...cheese, ...bad } }, 400);
    }
    const other = await makeAccount();
    const cat = await category('Theirs', 1, other.branch.id);
    const theirs = await item(cat, 'Theirs', {}, other.branch.id);
    await save({ itemIds: [samosa, theirs] }, 404);
    await save({ itemIds: [samosa, theirs], preview: true }, 404);
    await save({ branchId: other.branch.id, itemIds: [theirs] }, 404);
    expect([(await groups(samosa)).length, (await groups(theirs)).length]).toEqual([0, 0]);
    h.session = { user: { id: acc.customer.id, role: 'KITCHEN' } };
    await save({}, 403);
  });
});
