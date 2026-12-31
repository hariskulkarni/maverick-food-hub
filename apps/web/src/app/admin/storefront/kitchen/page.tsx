import { requireTenantAdmin } from '@/server/tenancy';
import { kitchenSettingsOf } from '@/lib/kitchen-settings';
import { KitchenSettingsForm } from './kitchen-settings-form';

export const metadata = { title: 'Admin · Storefront CMS · Kitchen & KOT' };
export const dynamic = 'force-dynamic';

export default async function CmsKitchenTab() {
  const restaurant = await requireTenantAdmin();
  return (
    <div className="p-4 sm:p-6 max-w-6xl">
      <KitchenSettingsForm
        restaurantId={restaurant.id}
        restaurantName={restaurant.name}
        initial={kitchenSettingsOf(restaurant.storefrontConfig)}
      />
    </div>
  );
}
