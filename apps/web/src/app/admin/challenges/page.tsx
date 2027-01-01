/** Restaurant-admin view of the challenges that count orders of their restaurant: its own and the platform's (read-only). */
import { requireTenantAdmin } from '@/server/tenancy';
import { ChallengesClient } from './challenges-client';
import { loadChallenges, loadPlatformChallenges } from './load-challenges';

export const metadata = { title: 'Admin · Challenges' };
export const dynamic = 'force-dynamic';

export default async function ChallengesPage() {
  const restaurant = await requireTenantAdmin();
  const [{ challenges, rewardsThisMonth }, platform] = await Promise.all([loadChallenges({ restaurantId: restaurant.id }), loadPlatformChallenges(restaurant.brandId)]);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Challenges</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Gamified offers that reward customers for repeat orders. Every reward
          auto-mints an Offer with a unique code the customer can use at
          checkout — the standard Offer engine handles redemption.
        </p>
      </header>
      <ChallengesClient
        challenges={[...challenges, ...platform]}
        rewardsThisMonth={rewardsThisMonth}
      />
    </div>
  );
}
