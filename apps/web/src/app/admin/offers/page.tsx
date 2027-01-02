import { loadOffers, promotionMenu } from '@/server/promotions';
import { requireTenantAdmin } from '@/server/tenancy';
import { OffersClient } from './offers-client';

export const metadata = { title: 'Admin · Offers' };
export const dynamic = 'force-dynamic';

export default async function OffersPage() {
  const restaurant = await requireTenantAdmin();

  const { branches, categories, menuItems } = await promotionMenu(restaurant.id);
  const { offers, kpis } = await loadOffers(restaurant.id, branches.map((b) => b.id));

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Offers</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Build, target and track promotions for {restaurant.name}. An order gets either a coupon or offers, whichever saves the customer more. Only offers marked Stackable add up.
        </p>
      </header>
      <OffersClient
        offers={JSON.parse(JSON.stringify(offers))}
        branches={branches}
        categories={categories}
        menuItems={JSON.parse(JSON.stringify(menuItems))}
        restaurantId={restaurant.id}
        kpis={kpis}
      />
    </div>
  );
}
