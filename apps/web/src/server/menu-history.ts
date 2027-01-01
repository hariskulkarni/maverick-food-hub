/**
 * Undo for bulk menu actions.
 *
 * The menu of a branch is read as flat rows (dishes, sizes, add-ons, …). A bulk action
 * edits a copy of those rows, or writes through its own queries; either way the rows that
 * differ afterwards are saved in MenuSnapshot, in the same transaction. Undo puts back only
 * the fields that action changed, so other edits made since stay.
 */
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { exactMoney } from '@/lib/checkout-helpers';
import { prisma } from './db';

type Tx = Prisma.TransactionClient;
type Value = string | number | boolean | null;
export type Row = { id: string } & Record<string, Value>;

/** Parents before children: rows are created in this order and removed in reverse. */
const TABLES = {
  category: { model: 'category', of: 'branch', fields: ['branchId', 'name', 'slug', 'imageUrl', 'sortOrder', 'isActive', 'scheduleEnabled'] },
  categoryHours: { model: 'categoryAvailability', of: 'category', fields: ['categoryId', 'dayOfWeek', 'startMin', 'endMin'] },
  item: {
    model: 'menuItem', of: 'branch',
    fields: ['branchId', 'categoryId', 'name', 'slug', 'description', 'price', 'isVeg', 'spicyLevel', 'prepTimeMin', 'imageUrl', 'isAvailable', 'isPopular', 'isRecommended', 'sortOrder'],
  },
  itemHours: { model: 'menuItemAvailability', of: 'item', fields: ['menuItemId', 'dayOfWeek', 'startMin', 'endMin'] },
  size: { model: 'menuItemVariant', of: 'item', fields: ['menuItemId', 'name', 'price', 'isDefault', 'isAvailable', 'sortOrder'] },
  group: { model: 'modifierGroup', of: 'item', fields: ['menuItemId', 'name', 'minSelect', 'maxSelect', 'required', 'sortOrder'] },
  option: { model: 'modifierOption', of: 'group', fields: ['modifierGroupId', 'name', 'priceDelta', 'isDefault', 'isAvailable', 'sortOrder'] },
  novaryqLink: { model: 'novaryqItemLink', of: 'item', fields: ['restaurantId', 'menuItemId', 'novaryqItemCode'] },
} as const;
export type Table = keyof typeof TABLES;
const ORDER = Object.keys(TABLES) as Table[];
const PARENT: Partial<Record<Table, [Table, string]>> = {
  categoryHours: ['category', 'categoryId'], item: ['category', 'categoryId'], itemHours: ['item', 'menuItemId'], size: ['item', 'menuItemId'],
  group: ['item', 'menuItemId'], option: ['group', 'modifierGroupId'], novaryqLink: ['item', 'menuItemId'],
};

export type Menu = Record<Table, Map<string, Row>>;
export interface Change { t: Table; id: string; before: Row | null; after: Row | null }

export const newId = () => randomUUID();
export const emptyMenu = (): Menu => Object.fromEntries(ORDER.map((t) => [t, new Map()])) as unknown as Menu;
/** Rows are never changed in place, so copying the maps is enough. */
export const cloneMenu = (m: Menu): Menu => Object.fromEntries(ORDER.map((t) => [t, new Map(m[t])])) as unknown as Menu;
export const setRow = (m: Menu, t: Table, id: string, patch: Record<string, Value>) => m[t].set(id, { ...m[t].get(id)!, ...patch });
const byOrder = (a: Row, b: Row) => Number(a.sortOrder) - Number(b.sortOrder) || (String(a.name) < String(b.name) ? -1 : 1);
export const childrenOf = (m: Menu, t: Table, parentId: string) => {
  const field = PARENT[t]![1];
  return [...m[t].values()].filter((r) => r[field] === parentId).sort(byOrder);
};
export const categoriesOf = (m: Menu) => [...m.category.values()].sort(byOrder);

export async function loadMenus(db: Tx, branchIds: string[]): Promise<Map<string, Menu>> {
  const menus = new Map(branchIds.map((id) => [id, emptyMenu()]));
  const branchOf = new Map<string, string>(); // category, dish or add-on group id -> branch
  for (const t of ORDER) {
    const { model, of, fields } = TABLES[t];
    const inBranch = { branchId: { in: branchIds } };
    const where = of === 'branch' ? inBranch : of === 'category' ? { category: inBranch } : of === 'item' ? { menuItem: inBranch } : { group: { menuItem: inBranch } };
    const rows: Row[] = await (db as any)[model].findMany({ where, select: Object.fromEntries(['id', ...fields].map((f) => [f, true])) });
    for (const raw of rows) {
      const row = { ...raw };
      for (const f of ['price', 'priceDelta']) if (f in row) row[f] = Number(row[f]); // Decimal
      const branchId = (row.branchId as string) ?? branchOf.get(row[PARENT[t]![1]] as string);
      const menu = menus.get(branchId);
      if (!menu) continue; // its parent was added between two of these reads
      branchOf.set(row.id, branchId);
      menu[t].set(row.id, row);
    }
  }
  return menus;
}

export const loadMenu = async (branchId: string, db: Tx = prisma) => (await loadMenus(db, [branchId])).get(branchId)!;

export function diffMenus(before: Menu, after: Menu): Change[] {
  const out: Change[] = [];
  for (const t of ORDER) {
    for (const [id, b] of before[t]) {
      const a = after[t].get(id) ?? null;
      if (!a || (a !== b && TABLES[t].fields.some((f) => a[f] !== b[f]))) out.push({ t, id, before: b, after: a });
    }
    for (const [id, a] of after[t]) if (!before[t].has(id)) out.push({ t, id, before: null, after: a });
  }
  return out;
}

const CHUNK = 500;
export async function applyChanges(tx: Tx, changes: Change[]): Promise<void> {
  const table = (t: Table) => (tx as any)[TABLES[t].model];
  for (const t of ORDER) {
    const added = changes.filter((c) => c.t === t && !c.before).map((c) => c.after);
    for (let i = 0; i < added.length; i += CHUNK) await table(t).createMany({ data: added.slice(i, i + CHUNK) });
  }
  for (const { t, id, before, after } of changes) {
    if (!before || !after) continue;
    const data = Object.fromEntries(TABLES[t].fields.filter((f) => before[f] !== after[f]).map((f) => [f, after[f]]));
    await table(t).updateMany({ where: { id }, data });
  }
  for (const t of [...ORDER].reverse()) {
    const gone = changes.filter((c) => c.t === t && !c.after).map((c) => c.id);
    if (gone.length > 0) await table(t).deleteMany({ where: { id: { in: gone } } });
  }
}

// ── Saving what a bulk action changed ────────────────────────────────────────

export type MenuActionName = 'import' | 'edit' | 'add' | 'delete' | 'copy' | 'duplicate' | 'merge' | 'reorder' | 'category' | 'photos' | 'addons' | 'undo';
export const KEEP_SNAPSHOTS = 20;
const KEEP_MS = 30 * 86_400_000;
export const snapshotCutoff = () => new Date(Date.now() - KEEP_MS);

/**
 * Runs one bulk change of one or more branch menus in a transaction, and saves what it changed.
 * The branch and its dishes are locked first, so nothing anyone else saves is recorded as part of it.
 */
export async function menuAction<T>(
  o: { branchIds: string[]; action: MenuActionName; actorId?: string | null; summary: string | ((result: T) => string) },
  run: (tx: Tx, menus: Map<string, Menu>) => Promise<T>,
): Promise<T> {
  const branchIds = [...new Set(o.branchIds)].sort();
  return prisma.$transaction(async (tx) => {
    // NO KEY UPDATE: new orders, which only point at these rows, are not held up.
    await tx.$queryRaw`SELECT "id" FROM "Branch" WHERE "id" = ANY(${branchIds}) ORDER BY "id" FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "MenuItem" WHERE "branchId" = ANY(${branchIds}) ORDER BY "id" FOR NO KEY UPDATE`;
    const before = await loadMenus(tx, branchIds);
    const result = await run(tx, before);
    const after = await loadMenus(tx, branchIds);
    for (const branchId of branchIds) {
      const changes = diffMenus(before.get(branchId)!, after.get(branchId)!);
      if (changes.length === 0) continue;
      await tx.menuSnapshot.create({
        data: {
          branchId, action: o.action, actorId: o.actorId ?? null, createdAt: new Date(),
          summary: typeof o.summary === 'string' ? o.summary : o.summary(result),
          data: changes as unknown as Prisma.InputJsonValue,
        },
      });
      const old = await tx.menuSnapshot.findMany({ where: { branchId }, orderBy: { createdAt: 'desc' }, skip: KEEP_SNAPSHOTS, select: { id: true } });
      await tx.menuSnapshot.deleteMany({ where: { branchId, OR: [{ id: { in: old.map((s) => s.id) } }, { createdAt: { lt: snapshotCutoff() } }] } });
    }
    return result;
  }, { timeout: 120_000, maxWait: 10_000 });
}

// ── Describing changes to people ─────────────────────────────────────────────

export interface Entry {
  id: string;
  type: 'item' | 'category';
  kind: 'new' | 'changed' | 'off' | 'removed';
  category: string;
  name: string;
  lines: { label: string; from: string | null; to: string | null }[];
  /** Undo only: changed again after the action being undone. */
  edited?: boolean;
  /** Import only: the row of the file, and how it found this dish. */
  row?: number;
  why?: 'id' | 'name' | 'only' | 'chosen' | 'new';
}

const LABELS: Record<string, string> = {
  name: 'Name', categoryId: 'Category', description: 'Description', price: 'Price', isVeg: 'Veg or non-veg', spicyLevel: 'Spicy level', prepTimeMin: 'Prep time',
  imageUrl: 'Photo', isAvailable: 'Available', isPopular: 'Popular', isRecommended: 'Recommended', sortOrder: 'Order', isActive: 'Switched on', scheduleEnabled: 'Schedule',
  isDefault: 'Chosen first', minSelect: 'Choose at least', maxSelect: 'Choose at most', required: 'Required', priceDelta: 'Extra price',
};

const ownerId = (menus: Menu[], { t, before, after }: Change): string | undefined => {
  const row = (after ?? before)!;
  if (t === 'item' || t === 'category') return row.id;
  if (t === 'option') return menus.map((m) => m.group.get(row.modifierGroupId as string)?.menuItemId).find(Boolean) as string | undefined;
  return row[PARENT[t]![1]] as string;
};

/** One entry per dish or category, with the old and the new value of everything that changes. */
export function describeChanges(from: Menu, to: Menu, changes = diffMenus(from, to)): Entry[] {
  const menus = [to, from];
  const get = (t: Table, id: Value) => menus.map((m) => m[t].get(id as string)).find(Boolean);
  const show = (f: string, v: Value | undefined, m: Menu): string | null => {
    if (v === null || v === undefined || v === '') return null;
    if (f === 'categoryId') return String((m.category.get(v as string) ?? get('category', v))?.name ?? '');
    if (f === 'price' || f === 'priceDelta') return exactMoney(Number(v));
    if (f === 'isVeg') return v ? 'Veg' : 'Non-veg';
    if (f === 'prepTimeMin') return `${v} min`;
    return typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
  };
  const entries = new Map<string, Entry>();
  for (const c of changes) {
    if (c.t === 'novaryqLink') continue;
    const id = ownerId(menus, c);
    const type = c.t === 'category' || c.t === 'categoryHours' ? 'category' : 'item';
    const owner = id && get(type, id);
    if (!owner) continue;
    let e = entries.get(owner.id);
    if (!e) {
      const was = from[type].get(owner.id);
      const is = to[type].get(owner.id);
      const kind = !was ? 'new' : !is ? 'removed' : type === 'item' && was.isAvailable && !is.isAvailable ? 'off' : 'changed';
      e = { id: owner.id, type, kind, name: String((was ?? owner).name), category: type === 'category' ? '' : String(get('category', owner.categoryId)?.name ?? ''), lines: [] };
      entries.set(owner.id, e);
    }
    if (c.t === 'itemHours' || c.t === 'categoryHours') {
      if (e.kind === 'changed' && !e.lines.some((l) => l.label === 'Opening times')) e.lines.push({ label: 'Opening times', from: null, to: 'changed' });
      continue;
    }
    const row = (c.after ?? c.before)!;
    const what = c.t === 'size' ? `Size ${row.name}` : c.t === 'group' ? `Add-on group ${row.name}` : c.t === 'option' ? `Add-on ${row.name}` : '';
    if (!c.before || !c.after) {
      if (what) {
        const value = c.t === 'group' ? 'yes' : show('price', row.price ?? row.priceDelta, to);
        e.lines.push({ label: what, from: c.before && value, to: c.after ? value : 'removed' });
      } else if (type === 'item' && c.after) {
        for (const f of ['price', 'isVeg']) e.lines.push({ label: LABELS[f]!, from: null, to: show(f, c.after[f], to) });
      }
      continue;
    }
    for (const f of TABLES[c.t].fields) {
      if (c.before[f] === c.after[f] || !LABELS[f]) continue;
      const label = what ? `${what}: ${LABELS[f]!.toLowerCase()}` : LABELS[f]!;
      e.lines.push({ label, from: show(f, c.before[f], from), to: show(f, c.after[f], to) });
    }
  }
  return [...entries.values()];
}

// ── Undo ─────────────────────────────────────────────────────────────────────

/** Every value of `name` that is free: `slug`, then slug-2, slug-3, … */
function freeSlug(m: Menu, t: 'item' | 'category', slug: string): string {
  const used = new Set([...m[t].values()].map((r) => r.slug));
  let s = slug;
  for (let n = 2; used.has(s); n++) s = `${slug}-${n}`;
  return s;
}

export interface UndoPlan { next: Menu; edited: Set<string>; notes: string[] }

/**
 * The menu with one saved action taken back.
 * `inUse`: dishes and categories that orders, combos, free gifts, offers or happy hours point at; they are never deleted.
 * `managed`: dishes whose name, price and availability belong to Novaryq.
 */
export function planUndo(current: Menu, saved: Change[], inUse: Set<string>, managed?: { ids: Set<string>; priceIsOurs: boolean }): UndoPlan {
  const next = cloneMenu(current);
  const edited = new Set<string>();
  let missing = 0;
  let kept = 0;
  let locked = 0;
  const touch = (c: Change) => { const id = ownerId([next, current], c); if (id) edited.add(id); };
  const differs = (t: Table, a: Row, b: Row) => TABLES[t].fields.some((f) => a[f] !== b[f]);

  for (const c of [...saved].sort((a, b) => ORDER.indexOf(a.t) - ORDER.indexOf(b.t))) {
    const { t, id, before, after } = c;
    const cur = next[t].get(id);
    if (!before) {
      if (cur && differs(t, cur, after!)) touch(c);
      continue; // removed below
    }
    const parent = PARENT[t];
    const orphan = (row: Row) => !!parent && !next[parent[0]].has(row[parent[1]] as string);
    if (!after) {
      if (cur) continue;
      if (orphan(before)) { missing++; continue; }
      // Imported again from Novaryq since, as another dish.
      if (t === 'novaryqLink' && [...next[t].values()].some((l) => l.novaryqItemCode === before.novaryqItemCode)) continue;
      const row = { ...before };
      if (t === 'item' || t === 'category') {
        row.slug = freeSlug(next, t, String(before.slug));
        const same = [...next[t].values()].some((r) => String(r.name).toLowerCase() === String(before.name).toLowerCase() && r.categoryId === before.categoryId);
        if (same) edited.add(id); // added again by hand since
      }
      next[t].set(id, row);
      continue;
    }
    if (!cur) { missing++; continue; }
    const patch: Record<string, Value> = {};
    for (const f of TABLES[t].fields) {
      if (before[f] === after[f] || cur[f] === before[f]) continue;
      if (t === 'item' && managed?.ids.has(id) && (f === 'name' || f === 'isAvailable' || (f === 'price' && !managed.priceIsOurs))) { locked++; continue; }
      if (cur[f] !== after[f]) touch(c);
      patch[f] = before[f];
    }
    if (orphan({ ...cur, ...patch })) { missing++; continue; }
    if (Object.keys(patch).length > 0) setRow(next, t, id, patch);
  }

  const added = (t: Table) => saved.filter((c) => c.t === t && !c.before && next[t].has(c.id)).map((c) => c.id);
  const staying = new Set<string>();
  for (const id of added('item')) {
    if (managed?.ids.has(id)) { staying.add(id); locked++; continue; }
    if (inUse.has(id)) { staying.add(id); kept++; setRow(next, 'item', id, { isAvailable: false }); }
  }
  const drop = (t: Table, id: string) => {
    for (const child of ORDER) if (PARENT[child]?.[0] === t) for (const r of childrenOf(next, child, id)) drop(child, r.id);
    next[t].delete(id);
  };
  for (const id of added('item')) if (!staying.has(id)) drop('item', id);
  for (const t of ['option', 'group', 'size', 'itemHours'] as const) {
    for (const id of added(t)) {
      const row = next[t].get(id)!;
      const dish = t === 'option' ? next.group.get(row.modifierGroupId as string)?.menuItemId : row.menuItemId;
      if (!staying.has(dish as string)) drop(t, id);
    }
  }
  for (const id of added('category')) {
    if (inUse.has(id) || childrenOf(next, 'item', id).length > 0) kept++;
    else drop('category', id);
  }
  for (const id of added('categoryHours')) if (!saved.some((c) => c.t === 'category' && c.id === next.categoryHours.get(id)!.categoryId)) drop('categoryHours', id);

  const notes: string[] = [];
  if (kept) notes.push('Dishes added by this change that already have orders, or are used in a combo or offer, are switched off and not deleted. Their category stays too.');
  if (missing) notes.push('Some of what this change touched was deleted since, so that part cannot be put back.');
  if (locked) notes.push('Names, prices and availability of dishes managed in Novaryq stay as they are.');
  if (saved.some((c) => c.t === 'item' && !c.after)) notes.push('Deleted dishes come back, but not in the combos, free gifts, offers and favourites they were in.');
  return { next, edited, notes };
}

/** Dishes and categories added by `saved` that something else points at. Locks them, so no order can slip in before a delete. */
export async function findInUse(tx: Tx, saved: Change[]): Promise<Set<string>> {
  const ids = (t: Table) => saved.filter((c) => c.t === t && !c.before).map((c) => c.id);
  const items = ids('item');
  await tx.$queryRaw`SELECT "id" FROM "MenuItem" WHERE "id" = ANY(${items}) ORDER BY "id" FOR UPDATE`;
  const some = { some: {} };
  const [dishes, cats] = [
    await tx.menuItem.findMany({ where: { id: { in: items }, OR: [{ orderItems: some }, { comboItems: some }, { freebieRules: some }, { offerScopes: some }, { happyHourRules: some }] }, select: { id: true } }),
    await tx.category.findMany({ where: { id: { in: ids('category') }, OR: [{ offerScopes: some }, { happyHourRules: some }] }, select: { id: true } }),
  ];
  return new Set([...dishes, ...cats].map((r) => r.id));
}
