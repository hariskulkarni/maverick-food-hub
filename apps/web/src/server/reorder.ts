/** Rebuilds a past order as cart lines at today's prices. */
import { prisma } from './db';
import { hasPrice } from '@/lib/dish-price';
import { clampTwo } from '@/lib/utils';
import { isComboOrderable, servedAtTime } from './category-availability';
import { loadRulesForRestaurant, priceForCombo, priceForItem } from './happy-hours';
import { MenuSelectionError, resolveLineSelections } from './menu-selections';
import type { CartLine } from '@/app/(customer)/cart-context';

/**
 * The option ids behind a stored summary such as "Extra cheese, No onion". The order keeps only
 * names, so an unknown name, or one that two groups share, gives null: the customer must choose again.
 */
export function optionIdsFromSummary(summary: string | null, options: { id: string; name: string }[]): string[] | null {
  const ids: string[] = [];
  let rest = summary ?? '';
  const longestFirst = [...options].sort((a, b) => b.name.length - a.name.length);
  while (rest) {
    const hit = longestFirst.find((o) => o.name && (rest === o.name || rest.startsWith(`${o.name}, `)));
    if (!hit || options.filter((o) => o.name === hit.name).length > 1) return null;
    ids.push(hit.id);
    rest = rest.slice(hit.name.length + 2);
  }
  return ids;
}

export type ReorderLine = Omit<CartLine, 'id'>;

/** `at`: when the food is wanted. `skipped` holds the names of dishes that cannot be added as they were. Free gifts are left out silently. */
export async function buildReorder(orderId: string, customerId: string, at = new Date()): Promise<{ lines: ReorderLine[]; skipped: string[] } | null> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, customerId },
    select: {
      branchId: true,
      branch: { select: { restaurantId: true } },
      items: {
        where: { isFreebie: false },
        include: {
          menuItem: {
            include: {
              category: { include: { availabilities: true } },
              availabilities: true,
              variants: { orderBy: { sortOrder: 'asc' } },
              modifierGroups: { orderBy: { sortOrder: 'asc' }, include: { options: { orderBy: { sortOrder: 'asc' } } } }
            }
          },
          combo: { include: { items: { include: { menuItem: { select: { isAvailable: true } } } } } }
        }
      }
    }
  });
  if (!order) return null;

  const now = new Date();
  const rules = await loadRulesForRestaurant(order.branch.restaurantId, now);
  const lines: ReorderLine[] = [];
  const skipped: string[] = [];

  for (const it of order.items) {
    const same = { quantity: it.quantity, notes: it.notes ?? undefined, branchId: order.branchId };
    const m = it.menuItem;
    const c = it.combo;
    if (c && isComboOrderable(c)) {
      const { effectivePrice } = priceForCombo({ id: c.id, price: Number(c.price) }, rules, now);
      lines.push({ ...same, kind: 'combo', refId: c.id, name: c.name, unitPrice: effectivePrice, imageUrl: c.imageUrl });
      continue;
    }
    if (m && m.isAvailable && hasPrice(m) && servedAtTime(m, m.category, at).available) {
      const variant = m.variants.find((v) => v.name === it.selectedVariantName);
      const optionIds = optionIdsFromSummary(it.modifiersSummary, m.modifierGroups.flatMap((g) => g.options));
      const sizeKnown = variant ? true : !it.selectedVariantName && m.variants.length === 0;
      if (sizeKnown && optionIds) {
        try {
          const sel = resolveLineSelections(
            m.name,
            m.variants.map((v) => ({ ...v, price: Number(v.price) })),
            m.modifierGroups.map((g) => ({ ...g, options: g.options.map((o) => ({ ...o, priceDelta: Number(o.priceDelta) })) })),
            { selectedVariantId: variant?.id, selectedModifierOptionIds: optionIds }
          );
          const { effectivePrice } = priceForItem({ id: m.id, categoryId: m.categoryId, price: sel.variant?.price ?? Number(m.price) }, rules, now);
          lines.push({
            ...same,
            kind: 'item',
            refId: m.id,
            name: m.name,
            unitPrice: clampTwo(effectivePrice + sel.modifierDelta),
            imageUrl: m.imageUrl,
            isVeg: m.isVeg,
            selectedVariantId: sel.variant?.id ?? null,
            selectedModifierOptionIds: optionIds,
            variantName: sel.variantName,
            modifiersSummary: sel.modifiersSummary
          });
          continue;
        } catch (e) {
          if (!(e instanceof MenuSelectionError)) throw e;
        }
      }
    }
    skipped.push(it.name);
  }
  return { lines, skipped };
}
