import { prisma } from '@/server/db';
import { accessibleOrderScope } from '@/server/tenancy';
import { SoldOutList } from './sold-out-list';

export const metadata = { title: 'Kitchen · Sold out' };
export const dynamic = 'force-dynamic';

export default async function KitchenMenuPage() {
  const scope = await accessibleOrderScope();
  if (!scope) return <div className="p-6">No restaurant for this account.</div>;
  const items = await prisma.menuItem.findMany({
    where: { branchId: { in: scope.branchIds } },
    orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, isAvailable: true, branchId: true, category: { select: { name: true } } },
  });
  return (
    <SoldOutList
      items={items.map((i) => {
        const l = scope.labelByBranchId[i.branchId];
        return { id: i.id, name: i.name, isAvailable: i.isAvailable, group: scope.branchIds.length > 1 && l ? `${l.restaurantName}, ${l.branchName}: ${i.category.name}` : i.category.name };
      })}
    />
  );
}
