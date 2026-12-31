import { prisma } from '@/server/db';
import { accessibleOrderScope, requireTenantAdmin } from '@/server/tenancy';
import { HelpButton } from '@/components/help/help-button';
import { LogoMark } from '@/components/brand/logo';
import { PhoneOrdersClient } from '@/components/phone-orders/phone-orders-client';
import { NoBranchNotice } from '../no-branch-notice';

export const metadata = { title: 'Admin · Phone orders' };
export const dynamic = 'force-dynamic';

export default async function PhoneOrdersPage() {
  const restaurant = await requireTenantAdmin();
  const [branches, scope] = await Promise.all([
    prisma.branch.findMany({ where: { restaurantId: restaurant.id }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } }),
    accessibleOrderScope({ adminOnly: true }),
  ]);
  if (!scope || !branches.length) return <NoBranchNotice />;
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <LogoMark className="size-9 shrink-0" />
        <h1 className="display text-2xl font-semibold text-gradient-brand">Phone orders</h1>
        <HelpButton appArea="admin.phone-orders" className="ml-auto" />
      </div>
      <PhoneOrdersClient restaurantId={restaurant.id} branches={branches} channel={scope.groupChannel} />
    </div>
  );
}
