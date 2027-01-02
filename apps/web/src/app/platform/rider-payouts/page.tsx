import { loadRiderPayouts } from '@/server/platform-money';
import { requireCapability } from '@/server/tenancy';
import { Card, CardContent } from '@/components/ui/card';
import { money } from '@/lib/utils';
import { Clock, CheckCircle2, XCircle } from 'lucide-react';
import { FailedTrips } from './failed-trips';
import { RiderPayoutsClient } from './rider-payouts-client';

export const metadata = { title: 'Platform · Rider payouts' };
export const dynamic = 'force-dynamic';

export default async function RiderPayoutsPage() {
  await requireCapability('finance:read');
  const { rows, kpi, trips } = await loadRiderPayouts();

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Rider payouts</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Withdrawal requests from riders. Settle a request once the money has been sent — or mark it failed.
          Riders are told: we pay within 3 working days.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <Stat icon={Clock}        label={`Requested · ${kpi.requestedCount}`}   value={money(kpi.requested, { decimal: true })}  tone="warning" />
        <Stat icon={CheckCircle2} label="Paid · lifetime"                       value={money(kpi.paid, { decimal: true })}       tone="success" />
        <Stat icon={XCircle}      label="Failed"                                value={String(kpi.failed)}    tone="destructive" />
      </div>

      <FailedTrips trips={trips} />

      <RiderPayoutsClient initial={rows} />
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone }: { icon: any; label: string; value: string; tone: 'primary' | 'success' | 'warning' | 'destructive' }) {
  const cls = {
    primary:     'bg-primary/10 text-primary',
    success:     'bg-success/10 text-success',
    warning:     'bg-warning/10 text-warning',
    destructive: 'bg-destructive/10 text-destructive'
  }[tone];
  return (
    <Card>
      <CardContent className="p-4 flex items-center gap-3">
        <div className={`grid size-10 place-items-center rounded-lg shrink-0 ${cls}`}><Icon className="size-5" /></div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{label}</div>
          <div className="font-bold text-lg leading-tight">{value}</div>
        </div>
      </CardContent>
    </Card>
  );
}
