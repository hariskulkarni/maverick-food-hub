/** Which branch of a restaurant a customer orders from. Without a choice the page takes the same branch as ever. */
import { hasPriceWhere } from './category-availability';
import { prisma } from './db';

export interface BranchOption { id: string; name: string; line1: string; city: string }

/** The branches a customer may choose: switched on, not paused, and with a dish on sale. */
export const customerBranches = (restaurantId: string): Promise<BranchOption[]> =>
  prisma.branch.findMany({
    where: {
      restaurantId,
      isActive: true,
      menuItems: { some: { isAvailable: true, category: { isActive: true }, ...hasPriceWhere } },
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, line1: true, city: true },
  });

/** What the chooser lists: nothing when there is no choice, and always the branch on screen. */
export function branchChoices(usable: BranchOption[], { id, name, line1, city }: BranchOption): BranchOption[] {
  if (usable.length < 2) return [];
  return usable.some((b) => b.id === id) ? usable : [{ id, name, line1, city }, ...usable];
}
