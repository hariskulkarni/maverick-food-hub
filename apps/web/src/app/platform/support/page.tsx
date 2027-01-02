/**
 * Platform · Support tickets
 * Stats strip + filter chips + table with detail drawer for actions.
 */
import { requireCapability } from '@/server/tenancy';
import { loadSupportTickets } from '@/server/support-pages';
import { LifeBuoy } from 'lucide-react';
import { SupportClient } from './support-client';

export const metadata = { title: 'Platform · Support' };
export const dynamic = 'force-dynamic';

export default async function PlatformSupportPage() {
  await requireCapability('ops:read');

  const { tickets, stats } = await loadSupportTickets();

  return (
    <div className="p-4 sm:p-6 max-w-7xl space-y-6">
      <header>
        <h1 className="display text-3xl font-semibold flex items-center gap-2"><LifeBuoy className="size-7 text-primary" /> Support tickets</h1>
        <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
          Customer, rider, and restaurant tickets. Set the priority, answer and resolve.
        </p>
      </header>

      <SupportClient initial={JSON.parse(JSON.stringify(tickets))} stats={stats} />
    </div>
  );
}
