import { prisma } from '@/server/db';
import { requireTenantAdmin } from '@/server/tenancy';
import { auth } from '@/server/auth';
import { redirect } from 'next/navigation';
import { CombosManager } from './combos-manager';
import { NoBranchNotice } from '../no-branch-notice';
import { loadCombos } from '@/server/promotions';

export const metadata = { title: 'Admin · Combos' };
export const dynamic = 'force-dynamic';

export default async function AdminCombosPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    redirect('/login?next=/admin/combos&mode=admin');
  }
  const restaurant = await requireTenantAdmin();
  const loaded = await loadCombos(restaurant.id);
  if (!loaded) return <NoBranchNotice />;
  const { branchId, combos } = loaded;

  const menuItems = await prisma.menuItem.findMany({
    where: { branchId },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, price: true, isAvailable: true, categoryId: true, imageUrl: true }
  });

  const categories = await prisma.category.findMany({
    where: { branchId },
    orderBy: { sortOrder: 'asc' },
    select: { id: true, name: true }
  });

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl">
      <header>
        <h1 className="display text-3xl font-semibold">Combos</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Curated meal bundles for {restaurant.name}. Group 2+ menu items into a
          single combo with its own price, image, and availability toggle.
        </p>
      </header>
      <CombosManager
        branchId={branchId}
        combos={JSON.parse(JSON.stringify(combos))}
        menuItems={JSON.parse(JSON.stringify(menuItems))}
        categories={JSON.parse(JSON.stringify(categories))}
      />
    </div>
  );
}
