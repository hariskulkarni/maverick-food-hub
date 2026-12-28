import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { ResponsiveTable } from '@/components/responsive/responsive-table';
import { Card, CardContent } from '@/components/ui/card';
import { money } from '@/lib/utils';
import type { SettlementReport } from '@/server/settlement';

const rupees = (n: number) => money(n, { decimal: true });

/** Money the restaurant already has, what it owes us, and orders nobody should pay out yet. */
export function WhoHoldsMoney({ report }: { report: Pick<SettlementReport, 'summary' | 'lines'> }) {
  const s = report.summary;
  if (!s.directToMerchantOrders && !s.needsCheckOrders) return null;
  const check = report.lines.filter((l) => l.needsCheck);
  return (
    <section className="space-y-3" aria-labelledby="who-holds-money">
      <h2 id="who-holds-money" className="display text-xl font-semibold">Who holds the money</h2>

      {s.directToMerchantOrders > 0 && (
        <Card><CardContent className="space-y-3 p-4 sm:p-5">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">Collected by the restaurant</dt>
              <dd className="text-xl font-bold tabular-nums">{rupees(s.collectedByMerchant)}</dd>
              <dd className="text-xs text-muted-foreground">{s.directToMerchantOrders} {s.directToMerchantOrders === 1 ? 'order' : 'orders'}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Restaurant owes Flavrly</dt>
              <dd className="text-xl font-bold tabular-nums">{rupees(s.commissionReceivable)}</dd>
              <dd className="text-xs text-muted-foreground">Commission, fees and taxes on those orders</dd>
            </div>
          </dl>
          <p className="text-sm">These payments went straight to the restaurant&apos;s own account. They are not in the net payout, so do not pay them out again.</p>
        </CardContent></Card>
      )}

      {s.needsCheckOrders > 0 && (
        <div className="space-y-3 rounded-xl border border-warning/50 bg-warning/10 p-4 sm:p-5">
          <h3 className="flex items-start gap-2 font-semibold"><AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden /> {s.needsCheckOrders} {s.needsCheckOrders === 1 ? 'order needs' : 'orders need'} an ownership check</h3>
          <p className="text-sm">
            We have no clear record of whose account collected these payments. Find each one in the gateway dashboard before you pay the restaurant.
            {' '}<strong>{rupees(s.payoutHeld)}</strong> is held back from the net payout until then.
          </p>
          <ResponsiveTable
            columns={[
              { key: 'order', header: 'Order', primary: true },
              { key: 'date', header: 'Date' },
              { key: 'value', header: 'Order value', className: 'md:text-right tabular-nums' },
              { key: 'held', header: 'Held back', className: 'md:text-right tabular-nums' },
            ]}
            rows={check.map((l) => ({
              id: l.orderId,
              cells: {
                order: <Link className="inline-flex min-h-11 items-center font-mono underline underline-offset-4 md:min-h-0" href={`/platform/orders?q=${encodeURIComponent(l.code)}&period=all`}>{l.code}</Link>,
                date: l.date,
                value: rupees(l.netOrderValue),
                held: rupees(l.payoutHeld),
              },
            }))}
          />
        </div>
      )}
    </section>
  );
}
