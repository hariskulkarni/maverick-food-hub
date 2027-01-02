/** What the menu screen of a restaurant shows: the website's page and the staff app's route load it here. */
import { prisma } from './db';
import { STAFF_BRANCH_ORDER } from './branch-pause';
import { isCategoryAvailableNow } from './category-availability';
import { menuMasterState } from './novaryq/menu-master';

/** The menu of the branch asked for, or else of the first one; `branch` is null when the restaurant has none. */
export async function loadMenuWorkspace(restaurantId: string, branchId?: string) {
  const branches = await prisma.branch.findMany({
    where: { restaurantId },
    orderBy: STAFF_BRANCH_ORDER,
    select: { id: true, name: true },
  });
  const branch = branches.find((b) => b.id === branchId) ?? branches[0];
  if (!branch) return { branches, branch: null };
  // Include availability rows so the schedule editor opens pre-populated
  // and the row badge can resolve current status without a follow-up fetch.
  const categories = await prisma.category.findMany({
    where: { branchId: branch.id },
    orderBy: { sortOrder: 'asc' },
    include: { availabilities: true },
  });
  const items = await prisma.menuItem.findMany({
    where: { branchId: branch.id },
    orderBy: { sortOrder: 'asc' },
    include: {
      variants: { select: { id: true, name: true, price: true }, orderBy: { sortOrder: 'asc' } },
      modifierGroups: { select: { required: true, minSelect: true, options: { select: { priceDelta: true } } } },
    },
  });

  // Decorate each category with its server-resolved availability snapshot so
  // the badge is correct on first paint. Client never recomputes — it just
  // polls /api/admin/menu/categories/[id]/schedule when the editor saves.
  const decorated = categories.map((c) => ({
    ...c,
    statusNow: isCategoryAvailableNow({
      id: c.id,
      name: c.name,
      isActive: c.isActive,
      scheduleEnabled: c.scheduleEnabled,
      availabilities: c.availabilities,
    }),
  }));

  // "POS: Novaryq": linked items are read-only here; spreadsheet import is replaced by the Novaryq import.
  const master = await menuMasterState(restaurantId);
  const lockedIds = master.on
    ? (await prisma.novaryqItemLink.findMany({ where: { restaurantId, menuItem: { branchId: branch.id } }, select: { menuItemId: true } })).map((l) => l.menuItemId)
    : [];
  return { branches, branch, categories: decorated, items, master, lockedIds };
}
