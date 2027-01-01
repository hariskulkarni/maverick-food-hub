import { requireTenantAdmin } from '@/server/tenancy';
import { prisma } from '@/server/db';
import { TablesClient } from './tables-client';
import { NoBranchNotice } from '../no-branch-notice';

export const metadata = { title: 'Admin · Tables' };
export const dynamic = 'force-dynamic';

export default async function TablesPage() {
  const restaurant = await requireTenantAdmin();
  const branches = await prisma.branch.findMany({
    where: { restaurantId: restaurant.id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true }
  });
  if (!branches.length) return <NoBranchNotice />;

  const tables = await prisma.restaurantTable.findMany({
    where: { branch: { restaurantId: restaurant.id } },
    orderBy: [{ branch: { createdAt: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }]
  });

  return (
    <TablesClient
      dineInEnabled={restaurant.dineInEnabled}
      branches={branches}
      initialTables={JSON.parse(JSON.stringify(tables))}
    />
  );
}
