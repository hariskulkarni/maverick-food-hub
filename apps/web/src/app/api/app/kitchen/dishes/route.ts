/** GET /api/app/kitchen/dishes — every dish of the kitchen's branches, sold out or not. The change itself: PATCH /api/kitchen/menu/[id]. */
import { prisma } from '@/server/db';
import { kitchenScope, noStore, requireKitchen } from '@/server/kitchen-app';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await requireKitchen();
  if (session instanceof Response) return session;
  const scope = await kitchenScope(session.user.id);
  const items = scope ? await prisma.menuItem.findMany({
    where: { branchId: { in: scope.branchIds } },
    orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, isAvailable: true, branchId: true, category: { select: { name: true } } },
  }) : [];
  return noStore({ items: items.map((i) => ({ ...i, category: i.category.name, branch: scope!.branchName[i.branchId] })) });
}
