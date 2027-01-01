import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { requireCapability } from '@/server/tenancy';
import { loadDeviceRows } from '@/server/rider-insights/devices';
import { DevicesClient } from './devices-client';

export const metadata = { title: 'Platform · Rider phones' };
export const dynamic = 'force-dynamic';

/** Phone status of every active rider, who needs help first. Platform staff with riders:read. */
export default async function RiderDevicesPage() {
  await requireCapability('riders:read');
  return (
    <div className="max-w-7xl space-y-5 p-4 sm:p-6">
      <header>
        <Link href="/platform/riders" className="inline-flex min-h-11 items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-3.5" /> Riders
        </Link>
        <h1 className="display text-3xl font-semibold">Phone status of riders</h1>
        <p className="mt-1 text-sm text-muted-foreground">Who needs help first. The status explains a silence. It never lowers pay or rating.</p>
      </header>
      <DevicesClient rows={await loadDeviceRows()} now={Date.now()} />
    </div>
  );
}
