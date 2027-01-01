import { prisma } from '@/server/db';
import { REVENUE_STATUS_FILTER } from '@/server/reports/revenue';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { money } from '@/lib/utils';
import { requireTenantAdmin } from '@/server/tenancy';
import Link from 'next/link';
import { NoDeliveryNotice } from '../no-delivery-notice';
import { HelpButton } from '@/components/help/help-button';

export const metadata = { title: 'Admin · Branches' };

export default async function BranchesPage() {
  const restaurant = await requireTenantAdmin();
  const branches = await prisma.branch.findMany({
    where: { restaurantId: restaurant.id },
    include: { _count: { select: { menuItems: true, orders: { where: { status: REVENUE_STATUS_FILTER } }, riders: true } } }
  });
  return (
    <div className="p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="display text-2xl font-semibold">My branches</h1>
          <HelpButton appArea="admin.branches" />
        </div>
        <Button asChild><Link href="/admin/branches/new">+ Add branch</Link></Button>
      </div>
      <p className="text-sm text-muted-foreground">Each branch has its own menu, riders, and orders. Open a branch in a new city when you're ready to scale.</p>
      {branches.length > 1 && (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm">Customers see one branch on your restaurant page: the oldest one that takes orders and has dishes. They cannot choose another branch yet.</p>
      )}
      <NoDeliveryNotice restaurantId={restaurant.id} />
      <div className="grid gap-3 md:grid-cols-2">
        {branches.map((b) => (
          <Card key={b.id}><CardContent className="p-5">
            <div className="font-semibold" translate="no">{b.name}</div>
            <div className="text-sm text-muted-foreground">{b.line1}, {b.city}</div>
            <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
              <Stat label="Menu items" value={String(b._count.menuItems)} />
              <Stat label="Orders" value={String(b._count.orders)} />
              <Stat label="Riders" value={String(b._count.riders)} />
              <Stat label="Tax" value={`${b.taxRatePct}%`} />
              <Stat label="Base fee" value={money(b.baseDeliveryFee as any)} />
              <Stat label="Per-km" value={money(b.perKmDeliveryFee as any)} />
            </div>
          </CardContent></Card>
        ))}
      </div>
    </div>
  );
}
function Stat({ label, value }: { label: string; value: string }) {
  return <div className="rounded-md border p-2"><div className="text-xs text-muted-foreground">{label}</div><div className="font-medium">{value}</div></div>;
}
