import { loadCrossSells, promotionMenu } from '@/server/promotions';
import { requireTenantAdmin } from '@/server/tenancy';
import { CrossSellClient } from './cross-sell-client';

export const metadata = { title: 'Admin · Cross-sell' };
export const dynamic = 'force-dynamic';

export default async function CrossSellPage() {
  const restaurant = await requireTenantAdmin();
  const [{ branches, menuItems }, crossSells] = await Promise.all([promotionMenu(restaurant.id), loadCrossSells(restaurant.id)]);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl">
      <header>
        <h1 className="display text-3xl font-semibold">Cross-sell</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Curate "Frequently ordered together" suggestions for {restaurant.name}. Set a parent item, pick suggested items, and choose where they show up — product page, cart, or both.
        </p>
      </header>
      <CrossSellClient
        crossSells={JSON.parse(JSON.stringify(crossSells))}
        menuItems={JSON.parse(JSON.stringify(menuItems))}
        branches={branches}
      />
    </div>
  );
}
