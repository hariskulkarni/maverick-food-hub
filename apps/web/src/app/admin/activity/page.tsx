/**
 * Admin activity feed. Read-only view of the 50 most recent `AuditLog` rows
 * for this restaurant, filtered to `menu.*` and `integration.*` actions and
 * joined to the actor user for name/email.
 *
 * The page is a server component (auth gate + DB read); the rendered list +
 * filter chips live in the sibling client component.
 */
import { auth } from '@/server/auth';
import { redirect } from 'next/navigation';
import { loadRestaurantActivity } from '@/server/restaurant-activity';
import { requireTenantAdmin } from '@/server/tenancy';
import ActivityClient from './activity-client';
import { HelpButton } from '@/components/help/help-button';

export const metadata = { title: 'Admin · Activity' };
export const dynamic = 'force-dynamic';

export default async function ActivityPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    redirect('/login?next=/admin/activity&mode=admin');
  }
  const restaurant = await requireTenantAdmin();

  const data = await loadRestaurantActivity(restaurant.id);

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <header>
        <div className="flex items-center gap-2">
          <h1 className="display text-2xl font-semibold">Activity</h1>
          <HelpButton appArea="admin.activity" />
        </div>
        <p className="text-sm text-muted-foreground">Menu and integration changes across {restaurant.name}.</p>
      </header>
      <ActivityClient rows={data} />
    </div>
  );
}
