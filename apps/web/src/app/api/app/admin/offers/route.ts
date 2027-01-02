import { serializeFreebieRule } from '@/app/api/admin/freebies/_helpers';
import imageLoader from '@/lib/image-loader';
import { prisma } from '@/server/db';
import { comboNames, loadCombos, loadCrossSells, loadFreebies, loadHappyHours, loadOffers, otherPromotionsNow, promotionMenu } from '@/server/promotions';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

const thumb = (src: string | null) => src && imageLoader({ src, width: 256 });
const num = (v: unknown) => (v == null ? null : Number(v));

/** GET /api/app/admin/offers : every promotion of the restaurant, as the website's offers, happy hours, freebies, combos and cross-sell pages show them. */
export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const { branches, categories, menuItems } = await promotionMenu(restaurant.id);
  const branchIds = branches.map((b) => b.id);
  const [offers, happy, names, combos, freebies, crossSells, others, looks] = await Promise.all([
    loadOffers(restaurant.id, branchIds),
    loadHappyHours(restaurant.id),
    comboNames(restaurant.id),
    loadCombos(restaurant.id),
    loadFreebies(restaurant.id),
    loadCrossSells(restaurant.id),
    otherPromotionsNow(restaurant.id, branchIds),
    prisma.menuItem.findMany({ where: { branchId: { in: branchIds } }, select: { id: true, isVeg: true, imageUrl: true } }),
  ]);
  const look = new Map(looks.map((l) => [l.id, l]));
  return Response.json({
    restaurantId: restaurant.id,
    branches,
    categories,
    dishes: menuItems.map((i) => ({ ...i, price: Number(i.price), isVeg: look.get(i.id)?.isVeg, thumb: thumb(look.get(i.id)?.imageUrl ?? null) })),
    offers: offers.offers.map((o) => ({
      id: o.id, name: o.name, description: o.description, type: o.type, code: o.code, percentOff: o.percentOff,
      flatOff: num(o.flatOff), maxDiscount: num(o.maxDiscount), minOrderAmount: num(o.minOrderAmount), rewardConfig: o.rewardConfig,
      restaurantId: o.restaurantId, branchId: o.branchId, issuedChannel: o.issuedChannel, redeemChannel: o.redeemChannel,
      minCustomerOrders: o.minCustomerOrders, validFrom: o.validFrom, validTo: o.validTo, usageLimit: o.usageLimit, usedCount: o.usedCount,
      perUserLimit: o.perUserLimit, isActive: o.isActive, priority: o.priority, autoApply: o.autoApply, stackable: o.stackable,
      imageUrl: o.imageUrl, thumb: thumb(o.imageUrl), fulfillmentScope: o.fulfillmentScope, schedules: o.schedules,
      categoryIds: o.appliesToCategories.map((c) => c.categoryId), itemIds: o.appliesToItems.map((i) => i.menuItemId),
    })),
    offerNumbers: offers.kpis,
    happyHours: happy.rules.map((r) => ({
      id: r.id, name: r.name, description: r.description, scope: r.scope, categoryId: r.categoryId, menuItemId: r.menuItemId, comboId: r.comboId,
      discountType: r.discountType, percentOff: r.percentOff, fixedPrice: num(r.fixedPrice), amountOff: num(r.amountOff), minPrice: num(r.minPrice),
      validFrom: r.validFrom, validTo: r.validTo, isActive: r.isActive, priority: r.priority, lifecycle: r.lifecycle,
      schedules: r.schedules.map(({ dayOfWeek, startMin, endMin }) => ({ dayOfWeek, startMin, endMin })),
    })),
    happyHourSavings: happy.savingsThisWeek,
    comboNames: names.map((c) => ({ ...c, price: Number(c.price) })),
    comboBranchId: combos?.branchId ?? null,
    combos: (combos?.combos ?? []).map((c) => ({
      id: c.id, name: c.name, slug: c.slug, description: c.description, price: Number(c.price), imageUrl: c.imageUrl, thumb: thumb(c.imageUrl),
      isAvailable: c.isAvailable, sortOrder: c.sortOrder, items: c.items.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity })),
    })),
    allowFreebies: restaurant.allowFreebies,
    freebieBranchId: freebies?.branchId ?? null,
    freebies: (freebies?.rules ?? []).map(serializeFreebieRule),
    crossSells: crossSells.map(({ id, parentItemId, suggestedItemId, sortOrder, surface, kind, source, isActive }) => ({ id, parentItemId, suggestedItemId, sortOrder, surface, kind, source, isActive })),
    others,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
