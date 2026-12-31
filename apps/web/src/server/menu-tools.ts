/** Copying, merging and changing the add-ons of parts of a menu. Each plans on a copy of the menu rows; menu-history.ts writes and undoes them. */
import { categoriesOf, childrenOf, cloneMenu, newId, setRow, type Menu, type Row, type Table } from './menu-history';
import { uniqueSlug } from './menu-io';

const lower = (v: unknown) => String(v ?? '').trim().toLowerCase();
const named = (rows: Row[], name: unknown) => rows.find((r) => lower(r.name) === lower(name));
const lastOrder = (rows: Row[]) => rows.reduce((m, r) => Math.max(m, Number(r.sortOrder)), 0);
const slugsOf = (m: Menu, t: 'item' | 'category') => new Set([...m[t].values()].map((r) => String(r.slug)));

/** Adds copies of the rows of `t` under one parent to another. */
function copyRows(from: Menu, to: Menu, t: Table, parentField: string, fromId: string, toId: string): void {
  for (const r of childrenOf(from, t, fromId)) {
    const id = newId();
    to[t].set(id, { ...r, id, [parentField]: toId });
    if (t === 'group') copyRows(from, to, 'option', 'modifierGroupId', r.id, id);
  }
}
/** A new dish with the sizes, add-ons and hours of `dish`. */
function copyDish(from: Menu, to: Menu, dish: Row, change: Partial<Row>, slugs: Set<string>): string {
  const id = newId();
  to.item.set(id, { ...dish, ...change, id, slug: uniqueSlug(String(change.name ?? dish.name), slugs) } as Row);
  for (const t of ['itemHours', 'size', 'group'] as const) copyRows(from, to, t, 'menuItemId', dish.id, id);
  return id;
}
function copyCategory(from: Menu, to: Menu, category: Row, change: Partial<Row>): string {
  const id = newId();
  const all = [...to.category.values()];
  to.category.set(id, { ...category, sortOrder: lastOrder(all) + 1, ...change, id, slug: uniqueSlug(String(change.name ?? category.name), slugsOf(to, 'category')) } as Row);
  copyRows(from, to, 'categoryHours', 'categoryId', category.id, id);
  return id;
}

function copyName(name: unknown, siblings: Row[]): string {
  const base = String(name).slice(0, 100);
  for (let n = 1; ; n++) {
    const next = `${base} (copy${n > 1 ? ` ${n}` : ''})`;
    if (!named(siblings, next)) return next;
  }
}

/** A second copy of a dish or category in the same menu, hidden from customers until switched on. */
export function planDuplicate(menu: Menu, what: { itemId: string } | { categoryId: string }): { next: Menu; name: string } | null {
  const next = cloneMenu(menu);
  const slugs = slugsOf(menu, 'item');
  if ('itemId' in what) {
    const dish = menu.item.get(what.itemId);
    if (!dish) return null;
    const siblings = childrenOf(menu, 'item', dish.categoryId as string);
    const name = copyName(dish.name, siblings);
    copyDish(menu, next, dish, { name, isAvailable: false, sortOrder: lastOrder(siblings) + 1 }, slugs);
    return { next, name };
  }
  const category = menu.category.get(what.categoryId);
  if (!category) return null;
  const name = copyName(category.name, categoriesOf(menu));
  const id = copyCategory(menu, next, category, { name, isActive: false });
  for (const dish of childrenOf(menu, 'item', category.id)) copyDish(menu, next, dish, { categoryId: id }, slugs);
  return { next, name };
}

/**
 * Copies categories of one branch into another. Dishes, sizes and add-ons are matched by name:
 * what is there already is updated, what is missing is added, and nothing is removed.
 */
export function planCopy(source: Menu, target: Menu, branchId: string, o: { categoryIds?: string[]; prices: boolean; availability: boolean }): Menu {
  const next = cloneMenu(target);
  const slugs = slugsOf(target, 'item');
  /** Fields of a matched row that follow the source. */
  const follow = (t: Table, from: Row, toId: string, fields: string[]) => {
    const all = [...fields, ...(o.prices ? ['price', 'priceDelta'] : []), ...(o.availability ? ['isAvailable'] : [])].filter((f) => f in from);
    setRow(next, t, toId, Object.fromEntries(all.map((f) => [f, from[f]!])));
  };
  for (const category of categoriesOf(source)) {
    if (o.categoryIds && !o.categoryIds.includes(category.id)) continue;
    const there = named(categoriesOf(next), category.name);
    const categoryId = there?.id ?? copyCategory(source, next, category, { branchId, ...(o.availability ? {} : { isActive: true }) });
    if (there && category.imageUrl) setRow(next, 'category', there.id, { imageUrl: category.imageUrl });
    for (const dish of childrenOf(source, 'item', category.id)) {
      const siblings = childrenOf(next, 'item', categoryId);
      const match = named(siblings, dish.name);
      if (!match) {
        const id = copyDish(source, next, dish, { branchId, categoryId, sortOrder: lastOrder(siblings) + 1, ...(o.availability ? {} : { isAvailable: true }) }, slugs);
        if (!o.availability) for (const t of ['size', 'group'] as const) for (const r of childrenOf(next, t, id)) {
          if (t === 'size') setRow(next, t, r.id, { isAvailable: true });
          else for (const opt of childrenOf(next, 'option', r.id)) setRow(next, 'option', opt.id, { isAvailable: true });
        }
        continue;
      }
      follow('item', dish, match.id, ['description', 'isVeg', 'spicyLevel', 'prepTimeMin', 'isPopular', 'isRecommended', ...(dish.imageUrl ? ['imageUrl'] : [])]);
      const add = (t: Table, r: Row, parentField: string, parentId: string, change: Partial<Row> = {}) => {
        const id = newId();
        const on = 'isAvailable' in r && !o.availability ? { isAvailable: true } : {};
        next[t].set(id, { ...r, ...on, ...change, id, [parentField]: parentId } as Row);
        return id;
      };
      const sizes = childrenOf(next, 'size', match.id);
      for (const size of childrenOf(source, 'size', dish.id)) {
        const same = named(sizes, size.name);
        if (same) follow('size', size, same.id, []);
        else add('size', size, 'menuItemId', match.id, sizes.some((s) => s.isDefault) ? { isDefault: false } : {});
      }
      for (const group of childrenOf(source, 'group', dish.id)) {
        const same = named(childrenOf(next, 'group', match.id), group.name);
        const groupId = same?.id ?? add('group', group, 'menuItemId', match.id);
        if (same) follow('group', group, same.id, ['minSelect', 'maxSelect', 'required']);
        for (const option of childrenOf(source, 'option', group.id)) {
          const sameOption = named(childrenOf(next, 'option', groupId), option.name);
          if (sameOption) follow('option', option, sameOption.id, []);
          else add('option', option, 'modifierGroupId', groupId);
        }
      }
    }
  }
  return next;
}

/**
 * Moves every dish of one category to the end of another and removes the empty one.
 * A dish whose name is already there is kept under "Name (Old category)", switched off if asked.
 */
export function planMerge(menu: Menu, fromId: string, toId: string, sameName: 'keep' | 'off'): { next: Menu; same: string[] } {
  const next = cloneMenu(menu);
  const from = menu.category.get(fromId)!;
  const same: string[] = [];
  let sortOrder = lastOrder(childrenOf(menu, 'item', toId));
  for (const dish of childrenOf(menu, 'item', fromId)) {
    const there = childrenOf(next, 'item', toId);
    let name = String(dish.name);
    const clash = !!named(there, name);
    if (clash) {
      same.push(dish.id);
      const base = `${name} (${from.name})`;
      name = base;
      for (let n = 2; named(there, name); n++) name = `${base} ${n}`;
    }
    setRow(next, 'item', dish.id, { categoryId: toId, sortOrder: ++sortOrder, name, ...(clash && sameName === 'off' ? { isAvailable: false } : {}) });
  }
  for (const h of childrenOf(menu, 'categoryHours', fromId)) next.categoryHours.delete(h.id);
  next.category.delete(fromId);
  return { next, same };
}


export interface AddonGroup {
  name: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: { name: string; priceDelta: number; isDefault: boolean }[];
}
/** What to do with a dish that already has a group of this name: update it and keep its other options, make it exactly the same, or leave it. */
export type SameGroup = 'update' | 'replace' | 'skip';

/** Gives every chosen dish one add-on group. Groups and options are matched by name, so their ids (which carts hold) stay. */
export function planAddons(menu: Menu, itemIds: string[], group: AddonGroup, same: SameGroup): Menu {
  const next = cloneMenu(menu);
  const { options, ...settings } = group;
  for (const menuItemId of itemIds) {
    const groups = childrenOf(menu, 'group', menuItemId);
    const there = named(groups, group.name);
    if (there && same === 'skip') continue;
    const groupId = there?.id ?? newId();
    if (there) setRow(next, 'group', groupId, settings);
    else next.group.set(groupId, { id: groupId, menuItemId, ...settings, sortOrder: groups.length ? lastOrder(groups) + 1 : 0 });
    const old = there ? childrenOf(menu, 'option', groupId) : [];
    const kept = new Set<string>();
    let sortOrder = old.length ? lastOrder(old) : -1;
    options.forEach((o, i) => {
      const match = named(old, o.name);
      if (match) kept.add(match.id);
      const place = same === 'replace' || !there ? i : match ? Number(match.sortOrder) : ++sortOrder;
      if (match) setRow(next, 'option', match.id, { ...o, sortOrder: place });
      else { const id = newId(); next.option.set(id, { id, modifierGroupId: groupId, ...o, isAvailable: true, sortOrder: place }); }
    });
    for (const o of old) {
      if (kept.has(o.id)) continue;
      if (same === 'replace') next.option.delete(o.id);
      // Its own ticks could make more than the new limit allows.
      else if (o.isDefault) setRow(next, 'option', o.id, { isDefault: false });
    }
  }
  return next;
}

/** Takes every add-on group of this name off the chosen dishes. */
export function planAddonRemoval(menu: Menu, itemIds: string[], name: string): Menu {
  const next = cloneMenu(menu);
  for (const id of itemIds) for (const g of childrenOf(menu, 'group', id)) {
    if (lower(g.name) !== lower(name)) continue;
    for (const o of childrenOf(menu, 'option', g.id)) next.option.delete(o.id);
    next.group.delete(g.id);
  }
  return next;
}

/** The different add-on groups of a menu, the most used first, with the dishes that have each. */
export function listAddons(menu: Menu): (AddonGroup & { itemIds: string[] })[] {
  const found = new Map<string, AddonGroup & { itemIds: string[] }>();
  for (const dish of menu.item.values()) for (const g of childrenOf(menu, 'group', dish.id)) {
    const group: AddonGroup = {
      name: String(g.name), required: !!g.required, minSelect: Number(g.minSelect), maxSelect: Number(g.maxSelect),
      options: childrenOf(menu, 'option', g.id).map((o) => ({ name: String(o.name), priceDelta: Number(o.priceDelta), isDefault: !!o.isDefault })),
    };
    const key = JSON.stringify(group).toLowerCase();
    const seen = found.get(key);
    if (!seen) found.set(key, { ...group, itemIds: [dish.id] });
    else if (!seen.itemIds.includes(dish.id)) seen.itemIds.push(dish.id);
  }
  return [...found.values()].sort((a, b) => b.itemIds.length - a.itemIds.length || a.name.localeCompare(b.name));
}
