import { saysNonVeg } from '@/lib/veg-mark';
import { prisma } from './db';
import { menuAction } from './menu-history';

export interface WrongMark { id: string; name: string; category: string; branchId: string; restaurantId: string; restaurant: string; byName: boolean }

/** Every dish of every restaurant with the green mark whose name, or else its category, says meat, fish or egg. */
export async function findWrongVegMarks(): Promise<WrongMark[]> {
  const dishes = await prisma.menuItem.findMany({
    where: { isVeg: true },
    orderBy: [{ branch: { restaurant: { name: 'asc' } } }, { name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, branchId: true, category: { select: { name: true } }, branch: { select: { restaurant: { select: { id: true, name: true } } } } },
  });
  return dishes.filter((d) => saysNonVeg(d.name, d.category.name)).map((d) => ({
    id: d.id, name: d.name, category: d.category.name, branchId: d.branchId, restaurantId: d.branch.restaurant.id, restaurant: d.branch.restaurant.name, byName: saysNonVeg(d.name),
  }));
}

/** Makes these dishes non-veg, all or none. Each restaurant sees it under History and can undo it. Throws when one of them changed meanwhile. */
export async function makeNonVeg(dishes: WrongMark[]): Promise<number> {
  return menuAction({ branchIds: dishes.map((d) => d.branchId), action: 'edit', summary: 'Corrected veg marks' }, async (tx) => {
    let count = 0;
    // The name is checked again: it may have been edited since the list was made.
    for (const d of dishes) count += (await tx.menuItem.updateMany({ where: { id: d.id, name: d.name, isVeg: true }, data: { isVeg: false } })).count;
    if (count !== dishes.length) throw new Error('A dish changed meanwhile. Nothing was changed. Look at the preview again.');
    return count;
  });
}
