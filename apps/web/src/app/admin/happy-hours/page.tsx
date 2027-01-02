/**
 * Restaurant-admin Happy Hours dashboard.
 *
 * Server component. Loads everything the client needs in one pass:
 *   - every Happy Hour rule (incl. schedules) scoped to this restaurant
 *   - lightweight category / menu-item / combo lists for the scope picker
 *
 * Each rule is bucketed by `lifecycleBucket(rule, now)` so the client can
 * render the Active / Upcoming / Expired counts without re-computing.
 */
import { comboNames, loadHappyHours, promotionMenu } from '@/server/promotions';
import { requireTenantAdmin } from '@/server/tenancy';
import { HappyHoursClient } from './happy-hours-client';

export const metadata = { title: 'Admin · Happy Hours' };
export const dynamic = 'force-dynamic';

export default async function HappyHoursPage() {
  const restaurant = await requireTenantAdmin();

  const [{ categories, menuItems }, combos, { rules, counts, savingsThisWeek }] = await Promise.all([
    promotionMenu(restaurant.id),
    comboNames(restaurant.id),
    loadHappyHours(restaurant.id)
  ]);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Happy Hours</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Time-of-day pricing for {restaurant.name}. Happy Hour rules rewrite the
          displayed unit price *before* the offer engine runs, so customers see
          and pay the discounted amount per piece.
        </p>
      </header>
      <HappyHoursClient
        rules={JSON.parse(JSON.stringify(rules))}
        categories={categories}
        menuItems={JSON.parse(JSON.stringify(menuItems))}
        combos={JSON.parse(JSON.stringify(combos))}
        counts={counts}
        savingsThisWeek={savingsThisWeek}
      />
    </div>
  );
}
