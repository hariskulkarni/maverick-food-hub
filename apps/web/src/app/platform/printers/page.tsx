import { notFound } from 'next/navigation';
import { requireCapability } from '@/server/tenancy';
import { AssistantPrinters } from '@/components/printers/assistant-printers';

export const metadata = { title: 'Platform · Printers' };
export const dynamic = 'force-dynamic';

export default async function PlatformPrintersPage() {
  const { user } = await requireCapability('ops:write');
  // Owner's rule: admin assistants only, as for phone orders.
  if (user.role !== 'ADMIN_ASSIST') notFound();
  return (
    <div className="space-y-4 p-4 sm:p-6 max-w-7xl">
      <h1 className="display text-2xl font-semibold">Printers</h1>
      <AssistantPrinters />
    </div>
  );
}
