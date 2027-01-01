/** Every imported row goes to exactly the right place, and anything uncertain is asked. Pure: the menu is a set of rows in memory. */
import { describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';

vi.mock('@/server/db', () => ({ prisma: {} }));

import { cleanPrice, parsePastedItems } from '@/lib/menu-paste';
import { alike, nameKey } from '@/lib/menu-names';
import { matchPhoto } from '@/lib/photo-match';
import { describeChanges, diffMenus, emptyMenu, type Menu, type Row } from '@/server/menu-history';
import { describeImport, menuWorkbook, parseMenuFile, planImport, type ImportOptions, type MenuRow } from '@/server/menu-io';

const cat = (id: string, name: string, sortOrder = 1) => ({ id, branchId: 'b1', name, slug: id, imageUrl: null, sortOrder, isActive: true, scheduleEnabled: false });
const dish = (id: string, categoryId: string, name: string, over: object = {}) => ({
  id, branchId: 'b1', categoryId, name, slug: id, description: null, price: 200, isVeg: true, spicyLevel: 0, prepTimeMin: 20, imageUrl: null,
  isAvailable: true, isPopular: false, isRecommended: false, sortOrder: 1, ...over,
});
function menu(...more: [keyof Menu, object][]): Menu {
  const m = emptyMenu();
  const rows: [keyof Menu, object][] = [
    ['category', cat('c1', 'Starters')], ['category', cat('c2', 'Main Course', 2)], ['category', cat('c3', 'అల్పాహారం', 3)],
    ['item', dish('i1', 'c1', 'Paneer Tikka')], ['item', dish('i2', 'c1', 'Samosa')], ['item', dish('i3', 'c2', 'Dal Fry')], ['item', dish('i4', 'c3', 'మసాలా దోశ')],
    ['size', { id: 's1', menuItemId: 'i1', name: 'Half', price: 120, isDefault: true, isAvailable: true, sortOrder: 0 }],
    ['group', { id: 'g1', menuItemId: 'i1', name: 'Extras', minSelect: 0, maxSelect: 2, required: false, sortOrder: 0 }],
    ['option', { id: 'o1', modifierGroupId: 'g1', name: 'Raita', priceDelta: 30, isDefault: false, isAvailable: true, sortOrder: 0 }],
    ...more,
  ];
  for (const [t, r] of rows) m[t].set((r as Row).id, r as Row);
  return m;
}
const plan = (rows: MenuRow[], options: ImportOptions = {}, m = menu()) => planImport(m, 'b1', { items: rows }, { strict: true, ...options });
const read = async (...lines: string[]) => (await parseMenuFile(Buffer.from(lines.join('\n')), 'menu.csv')).file;
const kinds = (p: { next: Menu }, m = menu()) => describeChanges(m, p.next).map((e) => `${e.kind} ${e.category || 'category'}/${e.name}`);
const pakoda = { name: 'Pakoda', price: 90, isVeg: true };

describe('which category', () => {
  it('letter case, spaces and invisible letters are the same category', () => {
    const p = plan([{ category: ' STARTERS ', ...pakoda }, { category: 'Main\u00a0 Course', ...pakoda }, { category: 'అల్పాహారం\u200c', ...pakoda }]);
    expect(p.next.category.size).toBe(3);
    expect(p.questions).toEqual([]);
  });

  it('a plural or a spelling mistake is asked once for all its rows, and nothing is made before the answer', () => {
    const rows = [{ row: 2, category: 'Starter', ...pakoda }, { row: 3, category: 'starter', name: 'Samosa', price: 25 }, { row: 4, category: 'Main Corse', ...pakoda }];
    const p = plan(rows);
    expect(diffMenus(menu(), p.next)).toEqual([]);
    expect(p.questions).toMatchObject([
      { key: 'c:starter', kind: 'category', rows: [2, 3], name: 'Starter', options: [{ kind: 'use', value: 'c1', name: 'Starters' }, { kind: 'new' }, { kind: 'skip' }] },
      { key: 'c:main corse', rows: [4], options: [{ value: 'c2' }, {}, {}] },
    ]);
    const answered = plan(rows, { answers: { 'c:starter': 'c1', 'c:main corse': 'new' } });
    expect(kinds(answered)).toEqual(['new category/Main Corse', 'changed Starters/Samosa', 'new Starters/Pakoda', 'new Main Corse/Pakoda']);
    expect(kinds(plan(rows, { answers: { 'c:starter': 'skip', 'c:main corse': 'skip' } }))).toEqual([]);
  });

  it('two spellings inside one file are not made into two categories', () => {
    const rows = [{ category: 'Dessert', ...pakoda }, { category: 'Desserts', name: 'Kulfi', price: 50, isVeg: true }];
    expect(plan(rows).questions).toMatchObject([{ key: 'c:desserts', options: [{ kind: 'use', value: 'as:c:dessert', name: 'Dessert' }, {}, {}] }]);
    expect(plan(rows, { answers: { 'c:desserts': 'as:c:dessert' } }).next.category.size).toBe(4);
  });

  it('two categories of one name: asked, but a downloaded menu stays where it is', async () => {
    const twins = () => menu(['category', cat('c9', 'starters', 9)], ['item', dish('i9', 'c9', 'Vada')]);
    const p = plan([{ category: 'Starters', ...pakoda }], {}, twins());
    expect(p.questions[0]!.options.map((o) => o.value)).toEqual(['c1', 'c9', 'skip']);
    const { file } = await parseMenuFile(await menuWorkbook(twins()), 'menu.xlsx');
    const again = planImport(twins(), 'b1', file, { strict: true });
    expect(describeImport(twins(), again)).toMatchObject({ entries: [], problems: [], left: [], questions: [] });
  });

  it('an answer that names a category of someone else is not taken', () => {
    const p = plan([{ category: 'Starter', ...pakoda }], { answers: { 'c:starter': 'their-category' } });
    expect(p.questions[0]!.answer).toBeUndefined();
    expect(diffMenus(menu(), p.next)).toEqual([]);
  });

  it('no category in the row: the only dish of that name is updated, anything else is asked', () => {
    const p = plan([{ name: 'Dal Fry', price: 210 }, { row: 3, ...pakoda }]);
    expect(p.next.item.get('i3')).toMatchObject({ price: 210, categoryId: 'c2' });
    expect(p.questions).toMatchObject([{ kind: 'category', name: '', rows: [3] }]);
  });
});

describe('which dish', () => {
  it('the same name in another category is asked, unless the file lists both', () => {
    const row = { category: 'Main Course', name: 'Samosa', price: 40, isVeg: true };
    const p = plan([row]);
    expect(p.questions).toMatchObject([{ key: 'd:0', kind: 'dish', options: [{ kind: 'move', value: 'i2', category: 'Starters' }, { kind: 'new' }, { kind: 'skip' }] }]);
    expect(diffMenus(menu(), p.next)).toEqual([]);
    expect(plan([row], { answers: { 'd:0': 'i2' } }).next.item.get('i2')).toMatchObject({ categoryId: 'c2', price: 40 });
    expect(plan([row], { answers: { 'd:0': 'new' } }).next.item.size).toBe(5);
    const both = plan([{ category: 'Starters', name: 'Samosa' }, row]);
    expect([both.questions.length, both.next.item.size]).toEqual([0, 5]);
  });

  it('a likely spelling mistake is asked, and the dish keeps its own name', () => {
    const rows = [{ category: 'Starters', name: 'Panner Tika', price: 250 }];
    expect(plan(rows).questions).toMatchObject([{ options: [{ kind: 'use', value: 'i1', name: 'Paneer Tikka' }, {}, {}] }]);
    expect(plan(rows, { answers: { 'd:0': 'i1' } }).next.item.get('i1')).toMatchObject({ name: 'Paneer Tikka', price: 250 });
  });

  it('IDs that slid to other rows are asked, not used to swap names', () => {
    const rows = [{ id: 'i1', category: 'Starters', name: 'Samosa', price: 20 }, { id: 'i2', category: 'Starters', name: 'Paneer Tikka', price: 250 }];
    const p = plan(rows);
    expect(p.questions.map((q) => q.kind)).toEqual(['id', 'id']);
    const byName = plan(rows, { answers: { 'i:0': 'i2', 'i:1': 'i1' } });
    expect([byName.next.item.get('i1'), byName.next.item.get('i2')]).toMatchObject([{ name: 'Paneer Tikka', price: 250 }, { name: 'Samosa', price: 20 }]);
  });

  it('a dish listed twice: the same row counts once, different rows are asked', () => {
    const p = plan([{ row: 2, category: 'Starters', ...pakoda }, { row: 3, category: 'starters', ...pakoda, name: 'PAKODA' }]);
    expect(p.next.item.size).toBe(5);
    expect(p.left).toMatchObject([{ row: 3, reasons: ['Same as row 2'] }]);
    const rows = [{ row: 2, category: 'Starters', ...pakoda }, { row: 3, category: 'Starters', ...pakoda, price: 95 }];
    expect(plan(rows).next.item.size).toBe(4);
    expect(plan(rows).questions).toMatchObject([{ key: 't:0', kind: 'twice', rows: [2, 3], options: [{ kind: 'row', value: '0', name: 'Price: 90' }, { value: '1', name: 'Price: 95' }, { kind: 'skip' }] }]);
    expect([...plan(rows, { answers: { 't:0': '1' } }).next.item.values()].at(-1)).toMatchObject({ name: 'Pakoda', price: 95 });
  });

  it('a new dish without a veg mark: a name with meat or egg decides, any other is asked', () => {
    const rows = [{ category: 'Starters', name: 'Kachori', price: 90 }, { category: 'Starters', name: 'Egg Roll', price: 90 }];
    expect(plan(rows).questions).toMatchObject([{ key: 'v:0', kind: 'veg' }]);
    expect([...plan(rows).next.item.values()].at(-1)).toMatchObject({ name: 'Egg Roll', isVeg: false });
    expect(plan(rows).next.item.size).toBe(5);
    expect([...plan(rows, { answers: { 'v:0': 'nonveg' } }).next.item.values()].find((i) => i.name === 'Kachori')).toMatchObject({ isVeg: false });
  });

  it('"veg" on a dish whose name says meat is asked, for new, changed and renamed dishes, but not for one left as it was', () => {
    const egg = [{ category: 'Starters', name: 'Egg Roll', price: 90, isVeg: true }];
    expect(plan(egg).questions).toMatchObject([{ key: 'm:0', kind: 'mark', options: [{ value: 'nonveg' }, { value: 'veg' }, { value: 'skip' }] }]);
    expect(plan(egg).next.item.size).toBe(4);
    for (const [answer, isVeg] of [['nonveg', false], ['veg', true]] as const) expect([...plan(egg, { answers: { 'm:0': answer } }).next.item.values()].at(-1)).toMatchObject({ name: 'Egg Roll', isVeg });
    expect(plan(egg, { answers: { 'm:0': 'skip' } }).next.item.size).toBe(4);
    const renamed = plan([{ id: 'i1', name: 'Chicken Tikka' }]);
    expect(renamed.questions).toMatchObject([{ kind: 'mark', name: 'Chicken Tikka' }]);
    const saved = plan(egg, { answers: { 'm:0': 'veg' } }).next;
    expect(plan([{ ...egg[0]!, price: 95 }], {}, saved).questions).toEqual([]);
  });

  it('says why each row matched, and counts the rows of each category', () => {
    const d = describeImport(menu(), plan([{ row: 2, id: 'i1', price: 210 }, { row: 3, category: 'Starters', name: 'Samosa' }, { row: 4, category: 'Drinks', name: 'Lassi', price: 60, isVeg: true }]));
    expect(d.entries.filter((e) => e.type === 'item')).toMatchObject([{ name: 'Paneer Tikka', row: 2, why: 'id' }, { name: 'Lassi', row: 4, why: 'new' }]);
    expect(d.unchanged).toMatchObject([{ name: 'Samosa', row: 3, why: 'name' }]);
    expect(d.places).toMatchObject([{ toName: 'Starters', isNew: false, added: 0, changed: 1, same: 1 }, { toName: 'Drinks', isNew: true, added: 1 }]);
  });

  it('the check code changes when the menu did', () => {
    const rows = [{ category: 'Starters', ...pakoda }];
    const code = (m: Menu) => describeImport(m, plan(rows, {}, m)).check;
    expect(code(menu())).toBe(code(menu()));
    expect(code(menu(['item', dish('i8', 'c1', 'Pakoda')]))).not.toBe(code(menu()));
  });
});

describe('sizes and add-ons', () => {
  it('a dish spread over rows is one dish with its sizes', async () => {
    const file = await read('Category,Item Name,Variation,Price,Veg', 'Starters,Paneer Tikka,Half,130,Veg', ',,Full,240,', 'Starters,Chicken 65,Half,150,Non-Veg', 'Starters,Chicken 65,Full,280,Non-Veg');
    const p = planImport(menu(), 'b1', file, { strict: true });
    expect([p.problems, p.questions, p.left]).toEqual([[], [], []]);
    const sizes = (id: string) => [...p.next.size.values()].filter((s) => s.menuItemId === id).map((s) => [s.name, s.price]);
    expect(p.next.item.get('i1')!.price).toBe(200); // its own price is not a size price
    expect(sizes('i1')).toEqual([['Half', 130], ['Full', 240]]);
    const chicken = [...p.next.item.values()].find((i) => i.name === 'Chicken 65')!;
    expect(chicken).toMatchObject({ price: 150, isVeg: false });
    expect(sizes(chicken.id)).toEqual([['Half', 150], ['Full', 280]]);
  });

  it('an add-on group with nearly the same name is asked, and its options follow', () => {
    const file = { groups: [{ category: 'Starters', name: 'Paneer Tikka', group: 'Extra', maxSelect: 3 }], options: [{ category: 'Starters', name: 'Paneer Tikka', group: 'Extra', option: 'Raita', priceDelta: 35 }] };
    expect(planImport(menu(), 'b1', file, { strict: true }).questions).toMatchObject([{ key: 'groups:0', kind: 'child', options: [{ value: 'g1', name: 'Extras' }, {}, {}] }]);
    const p = planImport(menu(), 'b1', file, { strict: true, answers: { 'groups:0': 'g1' } });
    expect([p.next.group.size, p.next.option.size, p.next.option.get('o1')!.priceDelta, p.next.group.get('g1')!.name]).toEqual([1, 1, 35, 'Extras']);
  });

  it('the sizes of a dish go where the answer sent the dish', () => {
    const file = { items: [{ category: 'Starter', name: 'Panner Tikka' }], sizes: [{ category: 'Starter', name: 'Panner Tikka', size: 'Half', price: 99 }] };
    const p = planImport(menu(), 'b1', file, { strict: true, answers: { 'c:starter': 'c1', 'd:0': 'i1' } });
    expect(p.next.size.get('s1')!.price).toBe(99);
    expect(p.problems).toEqual([]);
  });
});

describe('reading the file', () => {
  it('finds the column names below a logo and address lines', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await menuWorkbook(menu())) as any);
    for (const ws of wb.worksheets) ws.spliceRows(1, 0, ...['Flavrly', 'Spice Garden', '1 Main Road', 'GSTIN', 'Menu', 'Made on 31 Dec', 'Category list', ''].map((t) => [t]));
    const { file } = await parseMenuFile(Buffer.from(await wb.xlsx.writeBuffer()), 'menu.xlsx');
    expect(describeImport(menu(), planImport(menu(), 'b1', file, { strict: true }))).toMatchObject({ entries: [], problems: [], left: [], questions: [], unchanged: [{}, {}, {}, {}] });
  });

  it('reads prices as written, and never turns two prices into one', () => {
    const cases: [string, string][] = [['₹1,250.00', '1250.00'], ['Rs. 90', '90'], ['Rs.90/-', '90'], ['INR 1,25,000', '125000'], ['౧౮౦', '180'], ['१२०', '120'], ['.50', '.50'], ['-30', '-30'],
      ['120/200', ''], ['120 200', ''], ['1.250,00', ''], ['12,50', ''], ['free', ''], ['', '']];
    for (const [typed, price] of cases) expect([typed, cleanPrice(typed)]).toEqual([typed, price]);
    expect(parsePastedItems('Tea\tRs. 90\tVeg')[0]!.price).toBe('90');
  });

  it('a price it cannot read, an Excel error and a date are problems, not blanks', async () => {
    const { items } = await read('Category,Item Name,Price', 'Starters,Samosa,"12,50"', 'Starters,Paneer Tikka,#N/A');
    expect(items!.map((i) => i.problems)).toEqual([['Price "12,50" is not a number'], ['Price has an error in the file (#N/A)']]);
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Menu').addRows([['Category', 'Item Name', 'Size', 'Price'], ['Starters', 'Samosa', new Date('2026-02-01'), 20]]);
    const { file } = await parseMenuFile(Buffer.from(await wb.xlsx.writeBuffer()), 'm.xlsx');
    expect(file.sizes![0]!.problems).toEqual(['Excel turned Size into a date. Format the cell as text and type it again']);
  });

  it('text in a CSV stays as typed, and a file whose Telugu letters are lost is refused', async () => {
    expect((await read('Category,Item Name,Price', 'Bar,007,90', 'దోశలు,మసాలా దోశ,80')).items).toMatchObject([{ name: '007' }, { category: 'దోశలు', name: 'మసాలా దోశ' }]);
    await expect(parseMenuFile(Buffer.from([0x43, 0xe8, 0xff, 0x2c, 0x41]), 'm.csv')).rejects.toThrow(/letters/);
    const lost = planImport(menu(), 'b1', await read('Category,Item Name,Price,Veg', 'Starters,????? ???,80,Veg'), { strict: true });
    expect(lost.problems[0]!.reasons[0]).toMatch(/letters/);
  });

  it('names the columns and sheets that were not read', async () => {
    const wb = new ExcelJS.Workbook();
    for (const name of ['Veg', 'Non Veg']) wb.addWorksheet(name).addRows([['Category', 'Item Name', 'Price', 'GST'], ['Starters', 'Samosa', 20, 5]]);
    const { columns } = await parseMenuFile(Buffer.from(await wb.xlsx.writeBuffer()), 'm.xlsx');
    expect(columns!.notRead).toEqual({ columns: ['GST'], sheets: ['Non Veg'] });
  });
});

describe('names', () => {
  it.each([
    ['Starters', 'Starter', true], ['Rice & Biryani', 'Rice and Biriyani', true], ['Butter Naan', 'ButterNaan', true], ['Curries', 'Curry', true], ['మసాలా దోశ', 'మసాల దోశ', true],
    ['Chicken 65', 'Chicken 66', false], ['Veg Roll', 'Egg Roll', false], ['Starters', 'Veg Starters', false], ['Dal Fry', 'Dal Makhani', false], ['కోడి కూర', 'పప్పు కూర', false],
  ])('%s and %s: %s', (a, b, yes) => expect(alike(a, b)).toBe(yes));
  it('one key for one name', () => expect(nameKey(' Paneer\u00a0  TIKKA\u200b')).toBe(nameKey('paneer tikka')));
  it('Telugu dishes that differ only in vowel signs are not the same photo', () => {
    const dishes = [{ id: '1', name: 'కోడి' }, { id: '2', name: 'కూడు' }];
    expect(matchPhoto('కోడి.jpg', dishes)).toEqual({ dish: dishes[0], sure: true });
  });
});

it('column names may have signs in them, but a number column is not the name', async () => {
  const file = await read('Item #,Category,Dish,Price (₹),Veg / Non-Veg', '1,Starters,Pakoda,90,Veg');
  expect(file.items).toMatchObject([{ category: 'Starters', name: 'Pakoda', price: 90, isVeg: true }]);
});
