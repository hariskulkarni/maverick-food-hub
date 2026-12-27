import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { HelpButton } from '@/components/help/help-button';
import { RazorpaySetup } from '@/components/razorpay/setup';
import { activeMembership } from '@/server/tenancy';

export const metadata = { title: 'Admin · Razorpay setup' };
export const dynamic = 'force-dynamic';

export default async function RazorpaySetupPage() {
  const m = await activeMembership();
  if (m?.role !== 'ADMIN') {
    return <div className="p-6 text-sm text-muted-foreground">Only a restaurant admin can connect Razorpay.</div>;
  }
  return (
    <div className="max-w-4xl space-y-6 p-4 sm:p-6">
      <header>
        <Link href="/admin/payments" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> Payments</Link>
        <div className="flex items-center gap-2">
          <h1 className="display text-2xl font-semibold sm:text-3xl">Razorpay setup</h1>
          <HelpButton appArea="admin.payments" />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Take UPI, card and netbanking payments for {m.restaurant.name}. There are six steps. Your keys are saved in step 4, so do steps 2 to 4 without leaving this page.</p>
      </header>
      <RazorpaySetup key={m.restaurant.id} restaurantId={m.restaurant.id} scope="admin" />
    </div>
  );
}
