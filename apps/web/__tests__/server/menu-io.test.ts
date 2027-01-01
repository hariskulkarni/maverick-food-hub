/** Reading, planning and exporting a menu file. All pure: the menu is a set of rows in memory. */
import { describe, it, expect, vi } from 'vitest';
import ExcelJS from 'exceljs';

vi.mock('@/server/db', () => ({ prisma: {} }));

import { applyChanges, cloneMenu, describeChanges, diffMenus, emptyMenu, planUndo, type Menu, type Row } from '@/server/menu-history';
import { describeImport, menuWorkbook, MenuFileSchema, parseMenuFile, planImport, problemWorkbook, slugify, UnknownColumnsError, type ImportOptions, type MenuRow } from '@/server/menu-io';
import { planCopy, planDuplicate, planMerge } from '@/server/menu-tools';

const category = (id: string, name: string, over: object = {}) => ({ id, branchId: 'b1', name, slug: slugify(name), imageUrl: null, sortOrder: 1, isActive: true, scheduleEnabled: false, ...over });
const dish = (id: string, categoryId: string, name: string, over: object = {}) => ({
  id, branchId: 'b1', categoryId, name, slug: slugify(`${name}-${id}`), description: 'Smoky', price: 200, isVeg: false, spicyLevel: 2, prepTimeMin: 35, imageUrl: '/uploads/a.jpg',
  isAvailable: false, isPopular: true, isRecommended: false, sortOrder: 1, ...over,
});
function menu(): Menu {
  const m = emptyMenu();
  const put = (t: keyof Menu, ...rows: object[]) => rows.forEach((r) => m[t].set((r as Row).id, r as Row));
  put('category', category('c1', 'Starters'), category('c2', 'Mains', { sortOrder: 2 }));
  put('item', dish('i1', 'c1', 'Paneer Tikka'), dish('i2', 'c1', 'Samosa', { isAvailable: true, sortOrder: 2 }), dish('i3', 'c2', 'Dal Fry', { isVeg: true, isAvailable: true }), dish('i4', 'c2', '=Odd +name', { description: null, isAvailable: true, sortOrder: 2 }));
  put('size', { id: 's1', menuItemId: 'i1', name: 'Half', price: 120, isDefault: true, isAvailable: true, sortOrder: 0 }, { id: 's2', menuItemId: 'i1', name: 'Full', price: 200.5, isDefault: false, isAvailable: true, sortOrder: 1 });
  put('group', { id: 'g1', menuItemId: 'i1', name: 'Extras', minSelect: 0, maxSelect: 2, required: false, sortOrder: 0 });
  put('option', { id: 'o1', modifierGroupId: 'g1', name: 'Raita', priceDelta: 30, isDefault: false, isAvailable: true, sortOrder: 0 });
  return m;
}
const csv = (...lines: string[]) => Buffer.from(lines.join('\n'));
const read = async (...lines: string[]) => (await parseMenuFile(csv(...lines), 'menu.csv')).file;
const plan = (rows: MenuRow[], options: ImportOptions = {}, m = menu()) => planImport(m, 'b1', { items: rows }, { strict: true, ...options });
const changes = (p: { next: Menu }, m = menu()) => diffMenus(m, p.next);
const reasons = (p: { problems: { reasons: string[] }[] }) => p.problems.map((x) => x.reasons.join('. '));
const names = (m: Menu, categoryId: string) => [...m.item.values()].filter((i) => i.categoryId === categoryId).map((i) => i.name);

describe('reading a file', () => {
  it('knows other spellings of a column and reads numbers, yes/no and veg', async () => {
    const { items } = await read('item_name,category,Base Price,Veg,Available', 'Lassi,Drinks,"₹1,080",Veg,No', ',,,,', 'Kebab,Mains,320,Non-Veg,Yes');
    expect(items).toEqual([
      { row: 2, name: 'Lassi', category: 'Drinks', price: 1080, isVeg: true, isAvailable: false },
      { row: 4, name: 'Kebab', category: 'Mains', price: 320, isVeg: false, isAvailable: true },
    ]);
  });

  it('asks for the columns when it cannot tell, then uses the answer', async () => {
    const file = csv('Section,What,Rs', 'Drinks,Lassi,80');
    const error = await parseMenuFile(file, 'x.csv').catch((e) => e);
    expect(error).toBeInstanceOf(UnknownColumnsError);
    expect(error.columns).toMatchObject({ headerRow: 1, map: {}, headers: [{ index: 1, text: 'Section' }, { index: 2, text: 'What' }, { index: 3, text: 'Rs' }] });
    const { file: read } = await parseMenuFile(file, 'x.csv', { match: { headerRow: 1, map: { category: 1, name: 2, price: 3 } } });
    expect(read.items).toEqual([{ row: 2, category: 'Drinks', name: 'Lassi', price: 80 }]);
  });

  it('reads pasted rows with and without column names, and plain lines', async () => {
    const paste = async (text: string) => (await parseMenuFile(Buffer.from(text), 'x', { pasted: true, needCategory: false })).file.items;
    expect(await paste('Item Name\tPrice\tVeg\nLassi\t80\tVeg')).toEqual([{ row: 2, name: 'Lassi', price: 80, isVeg: true }]);
    expect(await paste('Lassi\t80\tVeg\tCold\nKebab\t300\tNon-Veg')).toMatchObject([{ name: 'Lassi', price: 80, isVeg: true, description: 'Cold' }, { name: 'Kebab', isVeg: false }]);
    expect(await paste('Dal Fry 180')).toEqual([{ row: 1, name: 'Dal Fry', price: 180 }]);
  });

  it('survives the trip through the browser unchanged', async () => {
    const { file } = await parseMenuFile(await menuWorkbook(menu()), 'menu.xlsx');
    expect(MenuFileSchema.parse(JSON.parse(JSON.stringify(file)))).toEqual(file);
    expect(MenuFileSchema.safeParse({ items: [{ price: 'free' }] }).success).toBe(false);
  });
});

describe('a price column under another name', () => {
  it('is asked about, unless every column is known or the person said there is none', async () => {
    await expect(read('Category,Dish,Cost', 'Drinks,Lassi,80')).rejects.toBeInstanceOf(UnknownColumnsError);
    expect((await read('Category,Dish,Rate', 'Drinks,Lassi,80')).items![0]!.price).toBe(80);
    expect((await read('Category,Dish,Available', 'Drinks,Lassi,No')).items).toHaveLength(1);
    const file = csv('Category,Dish,Notes', 'Drinks,Lassi,cold');
    expect((await parseMenuFile(file, 'm.csv', { match: { headerRow: 1, map: { category: 1, name: 2 } } })).file.items).toHaveLength(1);
  });
});

describe('what an import changes', () => {
  it('a missing or empty column changes nothing', async () => {
    const p = planImport(menu(), 'b1', await read('Category,Item Name,Price,Description,Veg', 'starters,PANEER TIKKA,,,', 'Mains,Dal Fry,190,,'), { strict: true });
    const row = p.next.item.get('i1')!;
    expect(row).toMatchObject({ description: 'Smoky', isVeg: false, spicyLevel: 2, prepTimeMin: 35, isAvailable: false, isPopular: true });
    // The name is typed in other letters, so that is the one change.
    expect(describeChanges(menu(), p.next).map((e) => e.lines)).toEqual([[{ label: 'Name', from: 'Paneer Tikka', to: 'PANEER TIKKA' }], [{ label: 'Price', from: '₹200.00', to: '₹190.00' }]]);
  });

  it('CLEAR empties an optional column and is a problem in others', async () => {
    const p = planImport(menu(), 'b1', await read('Category,Item Name,Description,Photo Link,Price', 'Starters,Paneer Tikka,CLEAR,CLEAR,', 'Starters,Samosa,,,CLEAR'), { strict: true });
    expect(p.next.item.get('i1')).toMatchObject({ description: null, imageUrl: null });
    expect(reasons(p)).toEqual(['Price cannot be cleared']);
  });

  it('an unknown veg word is a problem, and a new dish without one is asked', async () => {
    const p = planImport(menu(), 'b1', await read('Category,Item Name,Price,Veg', 'Starters,Paneer Tikka,200,Egg', 'Starters,Egg Roll,90,Egg', 'Starters,Pakoda,90,'), { strict: true });
    expect(reasons(p)).toEqual(['Veg must be Veg or Non-Veg, not "Egg"', 'Veg must be Veg or Non-Veg, not "Egg"']);
    expect(p.questions).toMatchObject([{ kind: 'veg', name: 'Pakoda' }]);
    expect(changes(p)).toEqual([]);
  });

  it('names what is wrong and changes none of it', () => {
    const p = plan([
      { category: 'Mains', name: 'No price', isVeg: true }, { name: 'Orphan', price: 10, isVeg: true }, { category: 'Mains', name: 'Hot', price: 90, isVeg: true, spicyLevel: 9 },
      { category: 'Mains', name: 'Minus', price: -5, isVeg: true }, { category: 'Mains', name: 'Link', price: 5, isVeg: true, imageUrl: 'http://x.example/a.jpg' },
      { id: 'i3', price: 5 }, { category: 'mains', name: 'dal fry', price: 5 },
    ], { ask: false });
    expect(reasons(p)).toEqual(['Missing price', 'Missing category', 'Spicy Level must be 0 to 3', 'Price cannot be negative', 'Photo Link must start with https://']);
    expect(changes(p)).toHaveLength(1);
  });

  it('finds a dish by its ID after a rename and a move, and refuses an ID that is not on this menu', () => {
    const p = plan([{ id: 'i1', category: 'Mains', name: 'Paneer Tikka Masala' }, { id: 'other-restaurant', category: 'Mains', name: 'X', price: 1, isVeg: true }, { id: 'i2', name: 'Paneer Tikka' }], { answers: { 'i:2': 'i2' } });
    expect(p.next.item.get('i1')).toMatchObject({ name: 'Paneer Tikka Masala', categoryId: 'c2', price: 200, slug: menu().item.get('i1')!.slug });
    expect(p.next.item.get('i2')!.name).toBe('Paneer Tikka');
    expect(p.next.item.size).toBe(4);
    expect(reasons(p)).toEqual(['This ID is not on this menu. Empty the ID cell to add it as new']);
  });

  it('refuses IDs of another restaurant on every sheet', () => {
    const p = planImport(menu(), 'b1', {
      categories: [{ id: 'x', category: 'Mine' }], sizes: [{ id: 'x', price: 1 }, { itemId: 'x', size: 'Half', price: 1 }],
      groups: [{ itemId: 'x', group: 'G' }], options: [{ id: 'x', option: 'O' }, { groupId: 'x', option: 'O' }],
    }, { strict: true });
    expect(p.problems).toHaveLength(6);
    expect(changes(p)).toEqual([]);
  });

  it('modes: add only, update only, and replace limited to the chosen categories', () => {
    const rows = [{ category: 'Starters', name: 'Paneer Tikka', price: 250 }, { category: 'Starters', name: 'Pakoda', price: 90, isVeg: true }, { category: 'Mains', name: 'Dal Fry', price: 1 }];
    const kinds = (o: ImportOptions) => describeChanges(menu(), plan(rows, o).next).map((e) => [e.kind, e.name]);
    expect(kinds({ mode: 'add' })).toEqual([['new', 'Pakoda']]);
    expect(kinds({ mode: 'update' })).toEqual([['changed', 'Paneer Tikka'], ['changed', 'Dal Fry']]);
    const p = plan(rows, { mode: 'replace', categoryIds: ['c1'] });
    expect([...p.off]).toEqual(['i2']);
    expect(p.next.item.get('i2')).toMatchObject({ isAvailable: false, name: 'Samosa' });
    expect(p.next.item.get('i3')).toEqual(menu().item.get('i3')); // Mains was not chosen
    expect(p.left).toMatchObject([{ name: 'Dal Fry' }]);
    expect(p.next.item.size).toBe(5); // nothing deleted
  });

  it('a dish that is in the file but has a problem is not switched off', () => {
    expect(plan([{ category: 'Starters', name: 'Samosa', problems: ['Price "x" is not a number'] }], { mode: 'replace', categoryIds: ['c1'] }).off.size).toBe(0);
  });

  it('sizes and add-ons are updated in place and new ones added', () => {
    const p = planImport(menu(), 'b1', {
      sizes: [{ category: 'Starters', name: 'Paneer Tikka', size: 'half', price: 130 }, { itemId: 'i1', size: 'Family', price: 500, isDefault: true }],
      groups: [{ id: 'g1', group: 'Add-ons', maxSelect: 3 }],
      options: [{ id: 'o1', priceDelta: 35 }, { groupId: 'g1', option: 'Salad' }],
    }, { strict: true });
    expect(p.problems).toEqual([]);
    expect(p.next.size.get('s1')).toMatchObject({ price: 130, isDefault: false });
    expect([...p.next.size.values()].map((s) => [s.name, s.sortOrder])).toEqual([['half', 0], ['Full', 1], ['Family', 2]]);
    expect(p.next.group.get('g1')).toMatchObject({ name: 'Add-ons', maxSelect: 3 });
    expect(p.next.option.get('o1')).toMatchObject({ name: 'Raita', priceDelta: 35 });
    expect(p.next.option.size).toBe(2);
  });

  it('importing the same rows again changes nothing', () => {
    const rows = [{ category: 'Snacks', name: 'Pakoda', price: 90, isVeg: true }, { category: 'Snacks', name: 'Bad', price: 1 }];
    const first = plan(rows);
    expect(diffMenus(menu(), first.next)).toHaveLength(2); // the category and the good dish
    expect(diffMenus(first.next, plan(rows, {}, first.next).next)).toEqual([]);
  });
});

describe('import into one category', () => {
  const rows = [{ name: 'Pakoda', price: 90, isVeg: true }, { name: 'Samosa', price: 25 }];

  it('needs no category column, for an existing or a new category', async () => {
    const { file } = await parseMenuFile(csv('Item Name,Price,Veg', 'Pakoda,90,Veg'), 'x.csv', { needCategory: false });
    await expect(parseMenuFile(csv('Item Name,Price,Veg', 'Pakoda,90,Veg'), 'x.csv')).rejects.toThrow(UnknownColumnsError);
    expect(names(planImport(menu(), 'b1', file, { strict: true, into: { categoryId: 'c1' } }).next, 'c1')).toContain('Pakoda');
    const p = planImport(menu(), 'b1', file, { strict: true, into: { newCategory: 'Snacks' } });
    const made = [...p.next.category.values()].find((c) => c.name === 'Snacks')!;
    expect(names(p.next, made.id)).toEqual(['Pakoda']);
  });

  it('a new category with no good dish is not made, and one that exists is used', () => {
    expect(plan([{ name: 'Bad' }], { into: { newCategory: 'Snacks' } }).next.category.size).toBe(2);
    expect(plan(rows, { into: { newCategory: 'starters' } }).next.category.size).toBe(2);
  });

  it('ignores the category column and says so', () => {
    const p = plan([{ category: 'Mains', name: 'Pakoda', price: 90, isVeg: true }], { into: { categoryId: 'c1' } });
    expect(p.categoryIgnored).toBe(true);
    expect(names(p.next, 'c1')).toContain('Pakoda');
    expect(plan(rows, { into: { categoryId: 'c1' } }).categoryIgnored).toBe(false);
  });

  it('a dish in another category is added here as well, or moved', () => {
    const row = [{ name: 'dal fry', price: 210, isVeg: true }];
    const into = { categoryId: 'c1' };
    expect(plan(row, { into }).questions).toMatchObject([{ key: 'd:0', options: [{ kind: 'move', value: 'i3', category: 'Mains' }, { kind: 'new' }, { kind: 'skip' }] }]);
    const add = plan(row, { into, answers: { 'd:0': 'new' } });
    expect(add.next.item.get('i3')).toEqual(menu().item.get('i3'));
    expect(add.next.item.size).toBe(5);
    const move = plan(row, { into, answers: { 'd:0': 'i3' } });
    expect(move.next.item.size).toBe(4);
    expect(move.next.item.get('i3')).toMatchObject({ categoryId: 'c1', price: 210 });
  });

  it('a whole workbook goes into the category, and its sizes stay with the dish they came from', async () => {
    const { file } = await parseMenuFile(await menuWorkbook(menu(), { categoryIds: ['c1'] }), 'm.xlsx');
    const p = planImport(menu(), 'b1', file, { strict: true, into: { categoryId: 'c2' }, answers: { 'd:0': 'new', 'd:1': 'new' } });
    expect(p.problems).toEqual([]);
    expect(p.next.size.get('s1')!.menuItemId).toBe('i1');
    const copy = [...p.next.item.values()].find((i) => i.categoryId === 'c2' && i.name === 'Paneer Tikka')!;
    expect([...p.next.size.values()].filter((s) => s.menuItemId === copy.id).map((s) => s.name)).toEqual(['Half', 'Full']);
    expect([...p.next.option.values()]).toHaveLength(2);
  });
});

describe('workbook', () => {
  it('export then import without a change reports no change', async () => {
    const { file } = await parseMenuFile(await menuWorkbook(menu()), 'menu.xlsx');
    const p = planImport(menu(), 'b1', file, { strict: true });
    expect(describeImport(menu(), p)).toMatchObject({ entries: [], problems: [], left: [], unchanged: [{}, {}, {}, {}] });
    expect(diffMenus(menu(), p.next)).toEqual([]);
  });

  it('text that a spreadsheet could run is written as text', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await menuWorkbook(menu())) as any);
    const values = wb.getWorksheet('Items')!.getColumn(3).values;
    expect(values).toContain("'=Odd +name");
  });

  it('chosen categories only, or empty rows for them', async () => {
    const { file } = await parseMenuFile(await menuWorkbook(menu(), { categoryIds: ['c2'] }), 'menu.xlsx');
    expect(file.items!.map((i) => i.id)).toEqual(['i3', 'i4']);
    const blank = (await parseMenuFile(await menuWorkbook(menu(), { categoryIds: ['c2'], blank: true }), 'menu.xlsx')).file;
    expect(blank.items).toEqual([]);
    expect(changes(planImport(menu(), 'b1', blank, { strict: true }))).toEqual([]);
  });

  it('the rows to fix come back as typed, with the reason, and can be uploaded again', async () => {
    const file = await read('Category,Item Name,Price,Veg', 'Starters,Pakoda,90,Veg', 'Starters,Egg Roll,90,Egg');
    const first = planImport(menu(), 'b1', file, { strict: true });
    const buffer = await problemWorkbook(first, file);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);
    const row = wb.getWorksheet('Items')!.getRow(2);
    expect([row.getCell(6).value, row.getCell(14).value]).toEqual(['Egg', 'Veg must be Veg or Non-Veg, not "Egg"']);
    row.getCell(6).value = 'Non-Veg';
    const again = await parseMenuFile(Buffer.from(await wb.xlsx.writeBuffer()), 'rows-to-fix.xlsx');
    const p = planImport(first.next, 'b1', again.file, { strict: true });
    expect(describeChanges(first.next, p.next).map((e) => [e.kind, e.name])).toEqual([['new', 'Egg Roll']]);
  });
});

describe('copy, duplicate and merge', () => {
  it('a duplicate has its own sizes and add-ons, a free name, and is hidden', () => {
    const { next, name } = planDuplicate(menu(), { itemId: 'i1' })!;
    expect(name).toBe('Paneer Tikka (copy)');
    const copy = [...next.item.values()].find((i) => i.name === name)!;
    expect(copy).toMatchObject({ isAvailable: false, price: 200, sortOrder: 3 });
    expect([next.size.size, next.group.size, next.option.size]).toEqual([4, 2, 2]);
    expect(planDuplicate(next, { itemId: 'i1' })!.name).toBe('Paneer Tikka (copy 2)');
    expect(planDuplicate(menu(), { categoryId: 'c1' })!.next.item.size).toBe(6);
  });

  it('copies into another branch, keeping its prices and extra dishes when asked', () => {
    const target = emptyMenu();
    target.category.set('t1', category('t1', 'starters', { branchId: 'b2' }) as unknown as Row);
    target.item.set('t2', dish('t2', 't1', 'paneer tikka', { branchId: 'b2', price: 999, isAvailable: true }) as unknown as Row);
    target.item.set('t3', dish('t3', 't1', 'Only here', { branchId: 'b2' }) as unknown as Row);
    const next = planCopy(menu(), target, 'b2', { prices: false, availability: false });
    expect(next.item.get('t2')).toMatchObject({ price: 999, isAvailable: true, spicyLevel: 2 });
    expect(next.item.get('t3')).toEqual(target.item.get('t3'));
    expect([...next.item.values()].every((i) => i.branchId === 'b2')).toBe(true);
    expect([next.category.size, next.item.size, next.size.size, next.option.size]).toEqual([2, 5, 2, 1]);
    expect(planCopy(menu(), target, 'b2', { prices: true, availability: true }).item.get('t2')).toMatchObject({ price: 200, isAvailable: false });
    expect(diffMenus(next, planCopy(menu(), next, 'b2', { prices: false, availability: false }))).toEqual([]);
  });

  it('a merge keeps both dishes of the same name', () => {
    const m = menu();
    m.item.set('i5', dish('i5', 'c2', 'samosa', { isAvailable: true, sortOrder: 9 }) as unknown as Row);
    const { next, same } = planMerge(m, 'c1', 'c2', 'off');
    expect(same).toEqual(['i2']);
    expect(next.item.get('i2')).toMatchObject({ categoryId: 'c2', name: 'Samosa (Starters)', isAvailable: false });
    expect(next.item.get('i1')).toMatchObject({ name: 'Paneer Tikka', sortOrder: 10 });
    expect(next.category.has('c1')).toBe(false);
    expect(planMerge(m, 'c1', 'c2', 'keep').next.item.get('i2')!.isAvailable).toBe(true);
  });
});

describe('undo', () => {
  it('puts back only what the change touched and flags later edits', () => {
    const before = menu();
    const after = plan([{ id: 'i1', price: 300 }, { category: 'New', name: 'Kulfi', price: 50, isVeg: true }]).next;
    const now = cloneMenu(after);
    now.item.set('i1', { ...now.item.get('i1')!, price: 333, spicyLevel: 0 });
    const undo = planUndo(now, diffMenus(before, after), new Set());
    expect(undo.next.item.get('i1')).toMatchObject({ price: 200, spicyLevel: 0 });
    expect([...undo.edited]).toEqual(['i1']);
    expect([undo.next.item.size, undo.next.category.size]).toEqual([4, 2]);
  });

  it('leaves Novaryq names, prices and availability alone', () => {
    const before = menu();
    const after = plan([{ id: 'i1', price: 300, spicyLevel: 0 }]).next;
    const undo = planUndo(after, diffMenus(before, after), new Set(), { ids: new Set(['i1']), priceIsOurs: false });
    expect(undo.next.item.get('i1')).toMatchObject({ price: 300, spicyLevel: 2 });
    expect(undo.notes.join()).toMatch(/Novaryq/);
  });
});

it('new rows are written in chunks', async () => {
  const sizes: number[] = [];
  const model = { createMany: async ({ data }: { data: unknown[] }) => { sizes.push(data.length); } };
  const p = plan(Array.from({ length: 1200 }, (_, i) => ({ category: 'Mains', name: `Dish ${i}`, price: 100, isVeg: true })));
  await applyChanges({ menuItem: model } as any, changes(p));
  expect(sizes).toEqual([500, 500, 200]);
});
