import { prisma } from '@/server/db';
import { requireTenantAdmin } from '@/server/tenancy';
import { TeamManager } from './team-manager';
import { HelpButton } from '@/components/help/help-button';

export const metadata = { title: 'Admin · Team' };
export const dynamic = 'force-dynamic';

export default async function TeamPage() {
  const restaurant = await requireTenantAdmin();
  const [branches, members] = await Promise.all([
    prisma.branch.findMany({ where: { restaurantId: restaurant.id }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, isActive: true } }),
    prisma.restaurantUser.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: { createdAt: 'asc' },
      select: { role: true, user: { select: { id: true, name: true, email: true, suspendedAt: true } } },
    }),
  ]);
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
        staff={members.map(({ user: { suspendedAt, ...user }, ...m }) => ({ ...user, suspended: !!suspendedAt, role: m.role, isOwner: user.id === restaurant.ownerUserId }))}
      />
    </div>
  );
}
