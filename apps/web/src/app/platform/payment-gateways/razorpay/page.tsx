import Link from 'next/link';
import { Settings } from 'lucide-react';
import { RazorpayConsole } from '@/components/razorpay/console';
import { Button } from '@/components/ui/button';
import { prisma } from '@/server/db';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { requireSuperAdmin } from '@/server/tenancy';

export const metadata = { title: 'Platform · Razorpay payments' };
export const dynamic = 'force-dynamic';

/** Lives under /platform/payment-gateways so the existing super-admin page gate covers it. */
export default async function PlatformRazorpayPage() {
  await requireSuperAdmin();
  const restaurants = await prisma.restaurant.findMany({ where: { id: { not: PLATFORM_RESTAURANT_ID } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  return (
    <div className="max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="display text-2xl font-semibold sm:text-3xl">Razorpay payments</h1>
          <p className="mt-1 text-sm text-muted-foreground">Payments, refunds, disputes and settlements across every restaurant.</p>
        </div>
        <Button asChild variant="outline" className="h-11"><Link href="/platform/payment-gateways"><Settings /> Connect a restaurant</Link></Button>
      </header>
      <RazorpayConsole scope="platform" restaurants={restaurants} />
    </div>
  );
}
