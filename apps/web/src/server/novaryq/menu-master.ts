/**
 * "POS: Novaryq" — Novaryq is the menu master (ADR-FNI-001 §2, §4.2).
 *
 * For a restaurant that switched it on, the name, price and availability of every
 * Flavrly item LINKED to a Novaryq item come from Novaryq (import, 86 webhooks,
 * reconcile) and are read-only on Flavrly. Unlinked (Flavrly-only) items, photos,
 * descriptions, variants and add-ons stay editable ("Import Novaryq menu" also refreshes
 * the add-on groups Novaryq sends for each item, matched by name). A channel-only price on Flavrly
 * is an explicit opt-in (allowPriceOverride). Bulk spreadsheet/template imports are
 * refused because they rewrite items by name; "Import Novaryq menu" is the way in.
 */
import { prisma } from '../db';
import { loadNovaryqConfig, novaryqFlagOn } from './config';

export interface MenuMasterState { on: boolean; allowPriceOverride: boolean; manageUrl: string | null }

export async function menuMasterState(restaurantId: string): Promise<MenuMasterState> {
  if (!novaryqFlagOn()) return { on: false, allowPriceOverride: false, manageUrl: null };
  const cfg = await loadNovaryqConfig(restaurantId);
  if (!cfg?.enabled || !cfg.menuMaster) return { on: false, allowPriceOverride: false, manageUrl: null };
  return { on: true, allowPriceOverride: cfg.allowPriceOverride, manageUrl: cfg.baseUrl };
}

const managed = (fields: string[], manageUrl: string | null, error: string) =>
  Response.json({ error, code: 'novaryq/managed', fields, manageUrl }, { status: 409 });

/** 409 when the patch would CHANGE a Novaryq-owned field of a linked item; null otherwise. `price` may be worked out from the current price. */
export async function novaryqItemLock(
  restaurantId: string,
  itemIds: string[],
  patch: { name?: string; price?: number | ((current: number) => number); isAvailable?: boolean },
): Promise<Response | null> {
  const st = await menuMasterState(restaurantId);
  if (!st.on) return null;
  const links = await prisma.novaryqItemLink.findMany({
    where: { restaurantId, menuItemId: { in: itemIds } },
    select: { menuItemId: true, menuItem: { select: { name: true, price: true, isAvailable: true } } },
  });
  const fields = new Set<string>();
  for (const { menuItem: m } of links) {
    const price = typeof patch.price === 'function' ? patch.price(Number(m.price)) : patch.price;
    if (patch.name !== undefined && patch.name !== m.name) fields.add('name');
    if (price !== undefined && !st.allowPriceOverride && Number(price) !== Number(m.price)) fields.add('price');
    if (patch.isAvailable !== undefined && patch.isAvailable !== m.isAvailable) fields.add('isAvailable');
  }
  if (fields.size === 0) return null;
  const list = [...fields];
  return managed(list, st.manageUrl, `Managed in Novaryq: change ${list.join(', ').replace('isAvailable', 'availability')} in your Novaryq POS — it syncs to Flavrly automatically.`);
}

/**
 * 409 when these categories hold linked items: "Import Novaryq menu" finds a dish by category and
 * name, so renaming or merging its category here would make the next import add every dish again.
 */
export async function novaryqCategoryLock(restaurantId: string, categoryIds: string[]): Promise<Response | null> {
  const st = await menuMasterState(restaurantId);
  if (!st.on || (await prisma.novaryqItemLink.count({ where: { restaurantId, menuItem: { categoryId: { in: categoryIds } } } })) === 0) return null;
  return managed(['category'], st.manageUrl, 'Managed in Novaryq: this category holds dishes that come from your Novaryq POS. Rename or move it there.');
}

/** 409 for spreadsheet / template imports while Novaryq is the menu master. */
export async function novaryqBulkImportLock(restaurantId: string): Promise<Response | null> {
  const st = await menuMasterState(restaurantId);
  if (!st.on) return null;
  return managed([], st.manageUrl, 'Your menu is managed in Novaryq. Use Admin → POS integration → Import Novaryq menu instead.');
}
