import { prisma } from '@/server/db';
import { getEffectivePayoutRule } from '@/server/payouts';
import { requireCapability } from '@/server/tenancy';
import { formatIst } from '@/lib/ist';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PayoutRuleEditor } from './editor';
import { Coins, Activity, History } from 'lucide-react';

export const metadata = { title: 'Platform · Payout rules' };
export const dynamic = 'force-dynamic';

export default async function PayoutRulesPage() {
  await requireCapability('finance:read');
  const [{ platformRule: rule }, history, stats] = await Promise.all([
    getEffectivePayoutRule(),
    prisma.deliveryPayoutRule.findMany({ orderBy: { effectiveFrom: 'desc' }, take: 20 }),
    prisma.riderAssignment.aggregate({
      where: { status: 'DELIVERED', deliveredAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
      _avg: { earningsAmt: true },
      _count: true,
      _sum: { earningsAmt: true }
    })
  ]);

  const now = new Date();
  const statusOf = (h: (typeof history)[number]) => {
    if (h.id === rule?.id) return <Badge variant="success">Active</Badge>;
    if (!h.isActive || (h.effectiveTo && h.effectiveTo <= now)) return <Badge variant="muted">Retired</Badge>;
    return h.effectiveFrom > now ? <Badge variant="warning">Scheduled</Badge> : <Badge variant="muted">Paused</Badge>;
  };

  const avg = Number(stats._avg.earningsAmt ?? 0);
  const sum = Number(stats._sum.earningsAmt ?? 0);

  return (
    <div className="p-4 sm:p-6 max-w-7xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-3xl font-semibold flex items-center gap-2"><Coins className="size-7 text-primary" /> Rider payout rules</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            Configure how riders get paid per delivery. The active rule applies to every order claimed from the pool;
            orders already taken keep the rule they were taken under. Waiting, minutes on the road and milestones are added
            at delivery.
          </p>
        </div>
        <div className="flex gap-3">
          <Stat icon={Activity} label="Deliveries · 30d"     value={stats._count.toLocaleString()} tone="primary" />
          <Stat icon={Coins}    label="Avg rider payout"     value={`₹${avg.toFixed(0)}`}          tone="success" />
          <Stat icon={Coins}    label="Total paid · 30d"     value={`₹${sum.toLocaleString('en-IN')}`} tone="primary" />
        </div>
      </header>

      <PayoutRuleEditor current={JSON.parse(JSON.stringify(rule ?? {}))} />

      <section>
        <h3 className="font-semibold flex items-center gap-2 mb-3"><History className="size-4 text-primary" /> Rule history</h3>
        <Card><CardContent className="p-0">
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 border-b">
              <tr>
                <th className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">Rule</th>
                <th className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">Base / km</th>
                <th className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">Peaks</th>
                <th className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">Effective</th>
                <th className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {history.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">No history yet.</td></tr>
              )}
              {history.map((h) => (
                <tr key={h.id} className={h.id === rule?.id ? 'bg-success/5' : ''}>
                  <td className="px-4 py-3">
                    <div className="font-medium" translate="no">{h.name}</div>
                    {h.notes && <div className="text-[11px] text-muted-foreground line-clamp-1" translate="no">{h.notes}</div>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    ₹{Number(h.baseAmount).toFixed(0)} + ₹{Number(h.perKmAmount).toFixed(0)}/km
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    Lunch ₹{Number(h.lunchPeakBonus).toFixed(0)} · Dinner ₹{Number(h.dinnerPeakBonus).toFixed(0)}
                    {Number(h.weekendBonus) > 0 && ` · Wknd ₹${Number(h.weekendBonus).toFixed(0)}`}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {formatIst(new Date(h.effectiveFrom), { dateStyle: 'medium', timeStyle: 'short' })}
                    {h.effectiveTo && <> — {formatIst(new Date(h.effectiveTo), { dateStyle: 'medium', timeStyle: 'short' })}</>}
                  </td>
                  <td className="px-4 py-3">
                    {statusOf(h)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </CardContent></Card>
      </section>
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone }: { icon: any; label: string; value: string; tone: 'success' | 'primary' }) {
  const cls = tone === 'success' ? 'bg-success/10 text-success border-success/30' : 'bg-primary/10 text-primary border-primary/30';
  return (
    <div className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 ${cls}`}>
      <Icon className="size-5" />
      <div>
        <div className="text-[10px] uppercase tracking-wider opacity-70">{label}</div>
        <div className="font-bold text-base leading-none">{value}</div>
      </div>
    </div>
  );
}
