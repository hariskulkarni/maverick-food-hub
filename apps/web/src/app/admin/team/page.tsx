import { restaurantTeam } from '@/server/restaurant-settings';
import { requireTenantAdmin } from '@/server/tenancy';
import { TeamManager } from './team-manager';
import { HelpButton } from '@/components/help/help-button';

export const metadata = { title: 'Admin · Team' };
export const dynamic = 'force-dynamic';

export default async function TeamPage() {
  const restaurant = await requireTenantAdmin();
  const { branches, staff } = await restaurantTeam(restaurant);
  return (
    <div className="max-w-4xl space-y-6 p-4 sm:p-6">
      <header>
        <div className="flex items-center gap-2">
          <h1 className="display text-2xl font-semibold">Team</h1>
          <HelpButton appArea="admin.staff" />
        </div>
        <p className="text-sm text-muted-foreground">Everyone who can sign in to {restaurant.name}. Give each person their own login.</p>
      </header>
      <TeamManager
        slug={restaurant.slug}
        branches={branches}
        staff={staff}
      />
    </div>
  );
}
