import { loadCodCollections } from '@/server/platform-money';
import { requireCapability } from '@/server/tenancy';
import { Card, CardContent } from '@/components/ui/card';
import { money } from '@/lib/utils';
import { Coins, Wallet, AlertTriangle } from 'lucide-react';
import { CodClient } from './cod-client';

export const metadata = { title: 'Platform · COD' };
export const dynamic = 'force-dynamic';

export default async function PlatformCodPage() {
  await requireCapability('finance:read');
  const { collections, riders, kpi } = await loadCodCollections();

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Cash on delivery</h1>
        <p className="text-sm text-muted-foreground mt-1">Track money in rider hands, deposits to the company account, and reconcile mismatches.</p>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <Stat icon={Coins}          label="Pending collection" value={money(kpi.pending, { decimal: true })}        tone="warning" />
        <Stat icon={Wallet}         label="Collected today"    value={money(kpi.collectedToday, { decimal: true })} tone="success" />
        <Stat icon={AlertTriangle}  label="Mismatches"         value={String(kpi.mismatches)}    tone="destructive" />
      </div>

      <CodClient
        initial={JSON.parse(JSON.stringify(collections))}
        riders={riders}
      />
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
