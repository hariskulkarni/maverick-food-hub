import { requireTenantAdmin } from '@/server/tenancy';
import { HelpButton } from '@/components/help/help-button';
import { PrintersClient } from '@/components/printers/printers-client';

export const metadata = { title: 'Admin · Printers' };
export const dynamic = 'force-dynamic';

export default async function PrintersPage() {
  const restaurant = await requireTenantAdmin();
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <h1 className="display text-2xl font-semibold">Printers</h1>
        <HelpButton appArea="admin.printers" className="ml-auto" />
      </div>
      <PrintersClient key={restaurant.id} restaurantId={restaurant.id} />
    </div>
  );
}
