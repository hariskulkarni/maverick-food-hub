/** The menu as the server sends it, and the rules of its screens. No React here: the website's tests run this file. */
import { changedPrice, type PriceChange } from './menu-bulk-price';
import { saysNonVeg } from './menu-veg-mark';

export interface Hours { dayOfWeek: number; startMin: number; endMin: number }
export interface Category {
  id: string; name: string; imageUrl: string | null; thumb: string | null; sortOrder: number; isActive: boolean;
  scheduleEnabled: boolean; status: 'available' | 'disabled' | 'no_schedule_rows' | 'off_hours'; hours: Hours[];
}
export interface Dish {
  id: string; categoryId: string; name: string; description: string | null; price: number; isVeg: boolean; spicyLevel: number; prepTimeMin: number;
  imageUrl: string | null; thumb: string | null; isAvailable: boolean; isPopular: boolean; isRecommended: boolean;
  variants: { id: string; name: string; price: number }[]; addonGroups: number; priced: boolean; wrongMark: 'name' | 'category' | null;
  locked: boolean; suggestedSizes: string[];
}
export interface Menu {
  branches: { id: string; name: string }[]; branchId: string | null; novaryq: { allowPriceOverride: boolean } | null; categories: Category[]; dishes: Dish[];
}

export const plural = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
export const dishCount = (n: number) => plural(n, 'dish', 'dishes');

// ── The list ────────────────────────────────────────────────────────────────
const KEEP = {
  all: () => true,
  available: (d: Dish) => d.isAvailable,
  soldout: (d: Dish) => !d.isAvailable,
  veg: (d: Dish) => d.isVeg,
  nonveg: (d: Dish) => !d.isVeg,
  nophoto: (d: Dish) => !d.imageUrl,
  noprice: (d: Dish) => !d.priced,
};
export type Filter = keyof typeof KEEP;
const LABELS: Record<Filter, string> = { all: 'All', available: 'Available', soldout: 'Sold out', veg: 'Veg', nonveg: 'Non-veg', nophoto: 'No photo', noprice: 'No price' };
export const filterChips = (dishes: Dish[]) => (Object.keys(KEEP) as Filter[]).map((id) => ({ id, label: LABELS[id], count: dishes.filter(KEEP[id]).length }));

export const shownDishes = (menu: Menu, { search = '', filter = 'all', categoryId = null }: { search?: string; filter?: Filter; categoryId?: string | null }) => {
  const q = search.trim().toLowerCase();
  return menu.dishes.filter((d) => KEEP[filter](d) && (!categoryId || d.categoryId === categoryId) && (!q || d.name.toLowerCase().includes(q)));
};

export type ListRow = { type: 'category'; key: string; category: Category; shown: number; total: number } | { type: 'dish'; key: string; dish: Dish };
/** Category by category. A category without a match is left out; an empty one shows only when nothing is filtered. */
export function listRows(menu: Menu, view: { search: string; filter: Filter; categoryId: string | null }): ListRow[] {
  const by = (dishes: Dish[]) => dishes.reduce((m, d) => m.set(d.categoryId, [...(m.get(d.categoryId) ?? []), d]), new Map<string, Dish[]>());
  const shown = by(shownDishes(menu, view));
  const all = by(menu.dishes);
  const plain = !view.search.trim() && view.filter === 'all';
  return menu.categories.filter((c) => (!view.categoryId || c.id === view.categoryId) && (plain || shown.has(c.id))).flatMap((category): ListRow[] => {
    const dishes = shown.get(category.id) ?? [];
    return [
      { type: 'category', key: `c:${category.id}`, category, shown: dishes.length, total: all.get(category.id)?.length ?? 0 },
      ...dishes.map((dish): ListRow => ({ type: 'dish', key: dish.id, dish })),
    ];
  });
}

export function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

// ── Prices ──────────────────────────────────────────────────────────────────
/** A typed amount in rupees, or null. */
export const amountOf = (text: string): number | null => (/^\d+(\.\d{1,2})?$/.test(text.trim()) ? Number(text) : null);
/** Lets only an amount be typed. */
export const typedAmount = (text: string) => text.replace(',', '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
export const typedWhole = (text: string) => text.replace(/\D/g, '');

export type PriceMode = 'keep' | 'more' | 'less' | 'percentMore' | 'percentLess' | 'set';
/** The price change that was asked for; null when there is none, or it is not complete. */
export function priceChange(mode: PriceMode, amount: string, round: 0 | 1 | 5 | 10): PriceChange | null {
  const n = amountOf(amount);
  if (mode === 'keep' || n === null || (mode === 'percentLess' && n > 100) || (mode === 'percentMore' && n > 1000)) return null;
  return {
    mode: mode === 'set' ? 'set' : mode.startsWith('percent') ? 'percent' : 'add',
    value: mode === 'less' || mode === 'percentLess' ? -n : n,
    ...(mode !== 'set' && round ? { roundTo: round } : {}),
  };
}
export interface PriceLine { key: string; name: string; from: number; to: number }
/** Old and new prices. A size replaces the price of its dish, so raising or lowering prices moves the sizes too. */
export const pricePreview = (dishes: Pick<Dish, 'id' | 'name' | 'price' | 'variants'>[], change: PriceChange): PriceLine[] =>
  dishes.flatMap((d) => [
    { key: d.id, name: d.name, from: d.price, to: changedPrice(d.price, change) },
    ...(change.mode === 'set' ? [] : d.variants.map((v) => ({ key: v.id, name: `${d.name} (${v.name})`, from: v.price, to: changedPrice(v.price, change) }))),
  ]);

// ── Add-ons ─────────────────────────────────────────────────────────────────
export interface AddonRow { key: number; name: string; price: string; isDefault: boolean }
export const filledAddons = (rows: AddonRow[]) => rows.filter((r) => r.name.trim() || r.price);
/** Why this group cannot be saved, or null. The same rules as the server. */
export function addonProblem(g: { name: string; required: boolean; least: string; most: string; rows: AddonRow[] }): string | null {
  const rows = filledAddons(g.rows);
  const least = g.required ? Math.max(1, Number(g.least)) : Number(g.least);
  const most = Number(g.most);
  return !g.name.trim() ? 'Give the group a name.'
    : rows.length === 0 ? 'Add at least one add-on.'
    : rows.some((r) => !r.name.trim()) ? 'Every add-on needs a name.'
    : rows.some((r) => r.price && amountOf(r.price) === null) ? 'A price is not complete.'
    : new Set(rows.map((r) => r.name.trim().toLowerCase())).size < rows.length ? 'Two add-ons have the same name.'
    : most < 1 || most > 50 || Number(g.least) > 50 ? 'Customers can choose 1 to 50 add-ons.'
    : least > most ? '"Choose at least" is more than "Choose at most".'
    : least > rows.length ? 'There are fewer add-ons than a customer must choose.'
    : rows.filter((r) => r.isDefault).length > most ? 'More add-ons are ticked at first than a customer may choose.'
    : null;
}

// ── Hours ───────────────────────────────────────────────────────────────────
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const timeText = (min: number) => {
  const h = Math.floor(min / 60) % 24;
  return min === 1440 ? 'Midnight' : `${h % 12 || 12}:${String(min % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const everyDay = (startMin: number, endMin: number, days = [0, 1, 2, 3, 4, 5, 6]): Hours[] => days.map((dayOfWeek) => ({ dayOfWeek, startMin, endMin }));
export const PRESETS: { name: string; hours: Hours[] }[] = [
  { name: 'Breakfast', hours: everyDay(420, 660) },
  { name: 'Lunch', hours: everyDay(720, 900) },
  { name: 'Dinner', hours: everyDay(1080, 1380) },
  { name: 'Weekend Specials', hours: everyDay(660, 1320, [0, 6]) },
];
/** What a new window of a day starts with: after the last one, or noon. Null when the day is full. */
export function nextWindow(hours: Hours[], dayOfWeek: number): Hours | null {
  const last = Math.max(-1, ...hours.filter((h) => h.dayOfWeek === dayOfWeek).map((h) => h.endMin));
  const startMin = last < 0 ? 720 : last;
  return startMin >= 1440 ? null : { dayOfWeek, startMin, endMin: Math.min(startMin + 60, 1440) };
}
export const copiedToAllDays = (hours: Hours[], day: number): Hours[] =>
  DAYS.flatMap((_, dayOfWeek) => hours.filter((h) => h.dayOfWeek === day).map((h) => ({ ...h, dayOfWeek })));

// ── Veg mark ────────────────────────────────────────────────────────────────
/** What to ask before dishes with meat, fish or egg in the name get the green mark; null when there are none. */
export function vegDoubt(dishes: { name: string; isVeg?: boolean | null }[]): string | null {
  const odd = dishes.filter((d) => d.isVeg && saysNonVeg(d.name)).map((d) => d.name.trim());
  if (odd.length === 0) return null;
  const names = odd.slice(0, 5).join(', ') + (odd.length > 5 ? ', …' : '');
  return `Marked veg, but the name says meat, fish or egg: ${names}. Customers who eat only vegetarian food trust this mark. Save it as veg anyway?`;
}

// ── Refusals ────────────────────────────────────────────────────────────────
interface Refusal { error?: unknown; code?: unknown; reason?: unknown; fields?: unknown; issues?: unknown }
/** What the server said about each field, whichever of its three shapes the route uses. */
export function refusedFields(body: unknown): Record<string, string> {
  const b = (body && typeof body === 'object' ? body : {}) as Refusal;
  const out: Record<string, string> = {};
  if (Array.isArray(b.issues)) for (const i of b.issues as { path?: unknown[]; message?: string }[]) { const f = String(i.path?.[0] ?? ''); if (f) out[f] ??= String(i.message); }
  else if (Array.isArray(b.fields)) for (const f of b.fields) out[String(f)] = String(b.error);
  else if (b.fields && typeof b.fields === 'object') for (const [f, m] of Object.entries(b.fields as Record<string, string[] | undefined>)) if (m?.[0]) out[f] = m[0];
  return out;
}
export const refusalReason = (body: unknown): string | undefined => {
  const b = (body && typeof body === 'object' ? body : {}) as Refusal;
  return typeof b.reason === 'string' ? b.reason : typeof b.code === 'string' ? b.code : undefined;
};
