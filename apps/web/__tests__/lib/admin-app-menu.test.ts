/** The rules of the staff app's menu screens, and its copies of the website's menu helpers. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addonProblem, amountOf, copiedToAllDays, filterChips, listRows, moved, nextWindow, priceChange, pricePreview, refusedFields, shownDishes, timeText, typedAmount, vegDoubt,
  type Dish, type Menu,
} from '../../../admin-native/lib/menu-rules';

const dish = (id: string, over: Partial<Dish> = {}): Dish => ({
  id, categoryId: 'c1', name: id, description: null, price: 100, isVeg: true, spicyLevel: 0, prepTimeMin: 20, imageUrl: '/p.jpg', thumb: null, isAvailable: true,
  isPopular: false, isRecommended: false, variants: [], addonGroups: 0, priced: true, wrongMark: null, locked: false, suggestedSizes: [], ...over,
});
const category = (id: string) => ({ id, name: id, imageUrl: null, thumb: null, sortOrder: 0, isActive: true, scheduleEnabled: false, status: 'available' as const, hours: [] });
const menu: Menu = {
  branches: [], branchId: 'b', novaryq: null, categories: [category('c1'), category('c2'), category('empty')],
  dishes: [dish('Paneer Tikka'), dish('Chicken 65', { isVeg: false, isAvailable: false }), dish('Dal Fry', { categoryId: 'c2', imageUrl: null, priced: false })],
};
const ids = (list: Dish[]) => list.map((d) => d.id);

it.each([['menu-names', 'menu-names'], ['menu-paste', 'menu-paste'], ['menu-veg-mark', 'veg-mark'], ['menu-bulk-price', 'bulk-price'], ['menu-photo-match', 'photo-match']])('%s is the same as on the website', (copy, original) => {
  expect(readFileSync(join(__dirname, `../../../admin-native/lib/${copy}.ts`), 'utf8')).toBe(readFileSync(join(__dirname, `../../src/lib/${original}.ts`), 'utf8'));
});

describe('the list', () => {
  it('filters and searches', () => {
    expect(ids(shownDishes(menu, { filter: 'soldout' }))).toEqual(['Chicken 65']);
    expect(ids(shownDishes(menu, { filter: 'available' }))).toEqual(['Paneer Tikka', 'Dal Fry']);
    expect(ids(shownDishes(menu, { filter: 'veg', categoryId: 'c1' }))).toEqual(['Paneer Tikka']);
    expect(ids(shownDishes(menu, { filter: 'nophoto' }))).toEqual(['Dal Fry']);
    expect(ids(shownDishes(menu, { search: ' dal ' }))).toEqual(['Dal Fry']);
    expect(Object.fromEntries(filterChips(menu.dishes).map((x) => [x.id, x.count]))).toEqual({ all: 3, available: 2, soldout: 1, veg: 2, nonveg: 1, nophoto: 1, noprice: 1 });
  });
  it('puts dishes under their category, and shows an empty one only without a filter', () => {
    const keys = (filter: 'all' | 'noprice') => listRows(menu, { search: '', filter, categoryId: null }).map((r) => r.key);
    expect(keys('all')).toEqual(['c:c1', 'Paneer Tikka', 'Chicken 65', 'c:c2', 'Dal Fry', 'c:empty']);
    expect(keys('noprice')).toEqual(['c:c2', 'Dal Fry']);
  });
  it('moves one thing in a list', () => {
    expect(moved(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moved(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});

describe('prices', () => {
  const sized = dish('Biryani', { price: 199, variants: [{ id: 'v', name: 'Full', price: 349 }] });
  it('reads what is typed', () => {
    expect([amountOf('99.50'), amountOf(''), amountOf('1.'), amountOf('-5')]).toEqual([99.5, null, null, null]);
    expect(typedAmount('1a2,5.0')).toBe('12.50');
  });
  it('moves sizes too, except when a price is set', () => {
    expect(pricePreview([sized], priceChange('percentMore', '10', 5)!).map((l) => [l.name, l.from, l.to])).toEqual([['Biryani', 199, 220], ['Biryani (Full)', 349, 385]]);
    expect(pricePreview([sized], priceChange('less', '50', 0)!).map((l) => l.to)).toEqual([149, 299]);
    expect(pricePreview([sized], priceChange('set', '250', 10)!).map((l) => l.to)).toEqual([250]);
  });
  it('has no change before it is complete', () => {
    expect([priceChange('keep', '5', 0), priceChange('more', '', 0), priceChange('percentLess', '101', 0)]).toEqual([null, null, null]);
  });
});

describe('checks before saving', () => {
  it('add-on groups', () => {
    const rows = [{ key: 1, name: 'Cheese', price: '', isDefault: true }, { key: 2, name: '', price: '', isDefault: false }];
    const g = { name: 'Extras', required: true, least: '0', most: '1', rows };
    expect(addonProblem(g)).toBeNull();
    expect(addonProblem({ ...g, name: ' ' })).toMatch('name');
    expect(addonProblem({ ...g, most: '0' })).toMatch('1 to 50');
    expect(addonProblem({ ...g, least: '2', most: '2' })).toMatch('fewer');
    expect(addonProblem({ ...g, rows: [rows[0]!, { ...rows[0]!, key: 3, name: 'cheese ' }] })).toMatch('same name');
  });
  it('doubts a green mark on meat', () => {
    expect(vegDoubt([{ name: 'Chicken 65', isVeg: true }, { name: 'Dal Fry', isVeg: true }])).toMatch('egg: Chicken 65. ');
    expect(vegDoubt([{ name: 'Chicken 65', isVeg: false }])).toBeNull();
  });
  it('category hours', () => {
    expect(nextWindow([], 1)).toEqual({ dayOfWeek: 1, startMin: 720, endMin: 780 });
    expect(nextWindow([{ dayOfWeek: 1, startMin: 0, endMin: 1410 }], 1)).toEqual({ dayOfWeek: 1, startMin: 1410, endMin: 1440 });
    expect(nextWindow([{ dayOfWeek: 1, startMin: 0, endMin: 1440 }], 1)).toBeNull();
    expect(copiedToAllDays([{ dayOfWeek: 2, startMin: 60, endMin: 120 }, { dayOfWeek: 3, startMin: 0, endMin: 30 }], 2)).toHaveLength(7);
    expect([0, 720, 1439, 1440].map(timeText)).toEqual(['12:00 AM', '12:00 PM', '11:59 PM', 'Midnight']);
  });
});

it('finds the fields of a refusal in all three shapes', () => {
  expect(refusedFields({ issues: [{ path: ['price'], message: 'Too low' }] })).toEqual({ price: 'Too low' });
  expect(refusedFields({ fields: { name: ['Needed'], price: undefined } })).toEqual({ name: 'Needed' });
  expect(refusedFields({ error: 'Managed in Novaryq', code: 'novaryq/managed', fields: ['name'] })).toEqual({ name: 'Managed in Novaryq' });
  expect(refusedFields(null)).toEqual({});
});
