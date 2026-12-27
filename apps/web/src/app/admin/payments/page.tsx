import Link from 'next/link';
import { Settings } from 'lucide-react';
import { HelpButton } from '@/components/help/help-button';
import { RazorpayConsole } from '@/components/razorpay/console';
import { Button } from '@/components/ui/button';
import { activeMembership } from '@/server/tenancy';

export const metadata = { title: 'Admin · Payments' };
export const dynamic = 'force-dynamic';

/** Razorpay money for the active restaurant. Restaurant ADMIN only; the API behind it checks again. */
export default async function AdminPaymentsPage() {
  const m = await activeMembership();
  if (m?.role !== 'ADMIN') {
    return <div className="p-6 text-sm text-muted-foreground">Only a restaurant admin can see payments.</div>;
  }
  return (
    <div className="max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="display text-2xl font-semibold sm:text-3xl">Payments</h1>
            <HelpButton appArea="admin.payments" />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Razorpay payments, refunds, disputes and settlements for {m.restaurant.name}.</p>
        </div>
        <Button asChild variant="outline" className="h-11"><Link href="/admin/payments/setup"><Settings /> Razorpay setup</Link></Button>
      </header>
      {/* Keyed so switching restaurant never leaves the previous one's rows on screen. */}
      <RazorpayConsole key={m.restaurant.id} scope="admin" />
    </div>
  );
}
