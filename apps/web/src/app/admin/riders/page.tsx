/**
 * Admin · Dedicated Riders
 *
 * Server component. Resolves the ADMIN's restaurant, loads its current
 * dispatch settings and dedicated-rider roster, and hands a
 * JSON-serialisable payload to the client component for editing.
 *
 * Riders are platform-level RiderProfile records — a rider is either FLEET
 * (platform-wide pool) or DEDICATED to one restaurant. This page lets the
 * restaurant choose its dispatch mode and manage its own dedicated roster.
 */
import { requireTenantAdmin } from '@/server/tenancy';
import { loadDedicatedRoster } from '@/server/dedicated-roster';
import { DedicatedRidersClient } from './dedicated-riders-client';
import { HelpButton } from '@/components/help/help-button';

export const metadata = { title: 'Admin · Dedicated Riders' };
export const dynamic = 'force-dynamic';

export default async function AdminRidersPage() {
  const restaurant = await requireTenantAdmin();

  const { isGroup, asked, riders, dispatch } = await loadDedicatedRoster(restaurant);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-5xl">
      <header>
        <div className="flex items-center justify-between gap-3">
          <h1 className="display text-3xl font-semibold">Dedicated Riders</h1>
          <HelpButton appArea="admin.riders" />
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          {isGroup
            ? 'Choose how your ready orders find a rider. Riders are shared across your whole group — any rider here can take orders from any restaurant in the group.'
            : 'Choose how your ready orders find a rider, and manage the riders dedicated to your restaurant.'}
        </p>
      </header>

      <DedicatedRidersClient
        initialRiders={JSON.parse(JSON.stringify(riders))}
        initialDispatch={JSON.parse(JSON.stringify(dispatch))}
        initialAsked={asked}
        isGroup={isGroup}
      />
    </div>
  );
}
