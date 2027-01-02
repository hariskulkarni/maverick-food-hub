import { requireTenantAdmin } from '@/server/tenancy';
import { prisma } from '@/server/db';
import { loadFreebies } from '@/server/promotions';
import { FreebiesClient } from './freebies-client';
import { serializeFreebieRule } from '@/app/api/admin/freebies/_helpers';
import { NoBranchNotice } from '../no-branch-notice';

export const metadata = { title: 'Admin · Freebies' };
export const dynamic = 'force-dynamic';

export default async function FreebiesPage() {
  const restaurant = await requireTenantAdmin();
  const loaded = await loadFreebies(restaurant.id);
  if (!loaded) return <NoBranchNotice />;
  const menuItems = await prisma.menuItem.findMany({
    where: { branchId: loaded.branchId },
    select: { id: true, name: true, isAvailable: true },
    orderBy: { name: 'asc' }
  });

  return (
    <FreebiesClient
      allowFreebies={restaurant.allowFreebies}
      initialRules={loaded.rules.map(serializeFreebieRule)}
      menuItems={menuItems}
    />
  );
}
