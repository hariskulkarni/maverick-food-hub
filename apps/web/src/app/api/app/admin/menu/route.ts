import type { NextRequest } from 'next/server';
import { hasPrice } from '@/lib/dish-price';
import imageLoader from '@/lib/image-loader';
import { saysNonVeg } from '@/lib/veg-mark';
import { suggestVariantsForName } from '@/server/indian-menu-catalog';
import { loadMenuWorkspace } from '@/server/menu-workspace';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

const thumb = (src: string | null) => src && imageLoader({ src, width: 256 });

/** GET /api/app/admin/menu?branch= : the whole menu of one branch, as the website's menu page shows it. */
export async function GET(req: NextRequest) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const asked = req.nextUrl.searchParams.get('branch') || undefined;
  const w = await loadMenuWorkspace(restaurant.id, asked);
  if (asked && w.branch?.id !== asked) return Response.json({ error: 'Branch not found.', reason: 'not_found' }, { status: 404 });
  const headers = { 'Cache-Control': 'no-store' };
  if (!w.branch) return Response.json({ branches: [], branchId: null, categories: [], dishes: [], novaryq: null }, { headers });
  const categoryName = new Map(w.categories.map((c) => [c.id, c.name]));
  const locked = new Set(w.lockedIds);
  return Response.json({
    branches: w.branches,
    branchId: w.branch.id,
    novaryq: w.master.on ? { allowPriceOverride: w.master.allowPriceOverride } : null,
    categories: w.categories.map((c) => ({
      id: c.id, name: c.name, imageUrl: c.imageUrl, thumb: thumb(c.imageUrl), sortOrder: c.sortOrder, isActive: c.isActive,
      scheduleEnabled: c.scheduleEnabled, status: c.statusNow.reason,
      hours: c.availabilities.map(({ dayOfWeek, startMin, endMin }) => ({ dayOfWeek, startMin, endMin })),
    })),
    dishes: w.items.map((i) => ({
      id: i.id, categoryId: i.categoryId, name: i.name, description: i.description, price: Number(i.price), isVeg: i.isVeg,
      spicyLevel: i.spicyLevel, prepTimeMin: i.prepTimeMin, imageUrl: i.imageUrl, thumb: thumb(i.imageUrl),
      isAvailable: i.isAvailable, isPopular: i.isPopular, isRecommended: i.isRecommended,
      variants: i.variants.map((v) => ({ id: v.id, name: v.name, price: Number(v.price) })),
      addonGroups: i.modifierGroups.length,
      priced: hasPrice(i),
      /** Marked veg although its name, or only its category, says meat, fish or egg. */
      wrongMark: !i.isVeg ? null : saysNonVeg(i.name) ? 'name' : saysNonVeg(i.name, categoryName.get(i.categoryId)) ? 'category' : null,
      locked: locked.has(i.id),
      suggestedSizes: suggestVariantsForName(i.name),
    })),
  }, { headers });
}
