/**
 * Admin · Coupon campaigns — list view.
 *
 * Loads all campaigns for the current restaurant, joins each one's linked Offer
 * and a redemption-count, then hands off to the client component for the
 * filter/search/CTA UX.
 *
 * Lifecycle is derived (active | paused | expired | draft) so the UI doesn't
 * need to query for the current time on the server multiple times.
 */
import { loadCampaigns } from '@/server/coupon-campaigns';
import { requireTenantAdmin } from '@/server/tenancy';
import { CampaignsClient } from './campaigns-client';

export const metadata = { title: 'Admin · Coupon campaigns' };
export const dynamic = 'force-dynamic';

export default async function CouponCampaignsPage() {
  const restaurant = await requireTenantAdmin();

  const { campaigns, kpis } = await loadCampaigns(restaurant.id);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Coupon campaigns</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Cross-channel coupons for {restaurant.name}. You hand out the code at the table, and the customer types it at online checkout.
        </p>
      </header>
      <CampaignsClient campaigns={campaigns} kpis={kpis} />
    </div>
  );
}
