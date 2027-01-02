import { requireCapability } from '@/server/tenancy';
import { Card, CardContent } from '@/components/ui/card';
import { OrdersExplorer } from './explorer';
import { money } from '@/lib/utils';
import { ScrollText, Wallet, Clock, AlertTriangle } from 'lucide-react';
import { loadPlatformOrders } from '@/server/platform-orders';

export const metadata = { title: 'Platform · Orders' };
export const dynamic = 'force-dynamic';

export default async function PlatformOrdersPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; payment?: string; restaurantId?: string; period?: string }> }) {
  const { user } = await requireCapability('ops:read');
  const { orders, totalMatching, restaurants, matchingGmv, avgOrderValue, avgFulfillMin, todayGmv, gmvDelta, filters } = await loadPlatformOrders(await searchParams);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Orders</h1>
        <p className="text-sm text-muted-foreground mt-1">Every order across every restaurant. Filter, search, and drill in to inspect.</p>
      </header>

      <div className="grid gap-4 md:grid-cols-4">
        <SmallStat icon={ScrollText} label="Matching"  value={totalMatching.toLocaleString('en-IN')} sub={`shown: ${orders.length}`} />
        <SmallStat icon={Wallet}     label="Sales" value={money(matchingGmv)} sub={`AOV ${money(avgOrderValue)}`} />
        <SmallStat icon={Clock}      label="Avg fulfilment" value={avgFulfillMin ? `${avgFulfillMin} min` : '—'} sub="placed → delivered" />
        <SmallStat icon={AlertTriangle} label="Today vs yesterday" value={`${gmvDelta >= 0 ? '+' : ''}${gmvDelta.toFixed(1)}%`} sub={`${money(todayGmv)} today`} tone={gmvDelta >= 0 ? 'success' : 'destructive'} />
      </div>

      <OrdersExplorer
        canManage={user.role === 'SUPER_ADMIN'}
        initial={JSON.parse(JSON.stringify(orders))}
        restaurants={restaurants}
        filters={filters}
      />
    </div>
  );
}

function SmallStat({ icon: Icon, label, value, sub, tone }: { icon: any; label: string; value: string; sub?: string; tone?: 'success' | 'destructive' }) {
  const cls = tone === 'success' ? 'bg-success/10 text-success' : tone === 'destructive' ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary';
  return (
    <Card>
      <CardContent className="p-4 flex items-center gap-3">
        <div className={`grid size-10 place-items-center rounded-lg shrink-0 ${cls}`}><Icon className="size-5" /></div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{label}</div>
          <div className="font-bold text-lg leading-tight">{value}</div>
          {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
        </div>
      </CardContent>
    </Card>
  );
}
