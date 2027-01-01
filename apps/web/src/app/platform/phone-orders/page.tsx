import { notFound } from 'next/navigation';
import { requireCapability } from '@/server/tenancy';
import { AssistantPhoneOrders } from '@/components/phone-orders/assistant-client';

export const metadata = { title: 'Platform · Phone orders' };
export const dynamic = 'force-dynamic';

export default async function PlatformPhoneOrdersPage() {
  const { user } = await requireCapability('ops:write');
  // Owner's rule: admin assistants only. The capability alone would also let the super admin in.
  if (user.role !== 'ADMIN_ASSIST') notFound();
  return (
    <div className="space-y-4 p-4 sm:p-6 max-w-7xl">
      <h1 className="display text-2xl font-semibold">Phone orders</h1>
      <AssistantPhoneOrders />
    </div>
  );
}
