/** Super-admin: create, edit, pause and resume challenges. Same screen and API as the restaurant's read-only view. */
import { ChallengesClient } from '@/app/admin/challenges/challenges-client';
import { loadChallenges } from '@/app/admin/challenges/load-challenges';
import { requireSuperAdmin } from '@/server/tenancy';

export const metadata = { title: 'Platform · Challenges' };
export const dynamic = 'force-dynamic';

export default async function PlatformChallengesPage() {
  await requireSuperAdmin();
  const { challenges, rewardsThisMonth } = await loadChallenges({});

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Challenges</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Rewards for repeat orders. A customer who reaches the target gets a personal coupon code to use at checkout.
          New challenges run at every restaurant.
        </p>
      </header>
      <ChallengesClient challenges={challenges} rewardsThisMonth={rewardsThisMonth} canManage />
    </div>
  );
}
