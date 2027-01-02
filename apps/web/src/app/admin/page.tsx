import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { Card, CardContent } from '@/components/ui/card';
import { staffCustomerName } from '@/lib/phone-order';
import { dashboardKpis, salesSeries, bestSellers, peakHours, paymentMixToday, customerInsights } from '@/server/analytics';
import { money, STATUS_LABELS } from '@/lib/utils';
import { activityText } from '@/lib/activity-text';
import { ChartsClient } from './charts-client';
import { ArrowRight, ScrollText, Truck, Wallet, Users, History, Network, Info } from 'lucide-react';
import { requireTenantAdmin } from '@/server/tenancy';
import { BranchStatusCard } from './branch-status-card';
import { StaffOrderAlerts } from '@/components/push/staff-order-alerts';
import { NoBranchNotice } from './no-branch-notice';
import { NoDeliveryNotice } from './no-delivery-notice';
import { getOnboardingState } from '@/server/onboarding';
import { SetupChecklist } from './setup-checklist';
import {
  resolveGroupReport, groupKpis, groupSalesSeries, groupPaymentMixToday, childBreakdownToday,
  type ChildBreakdownRow,
} from './reports/_group-metrics';
import { STAFF_BRANCH_ORDER } from '@/server/branch-pause';
import { TestBadge } from '@/components/test-mode';

// CRITICAL: every other /admin page sets dynamic = 'force-dynamic' (see
// orders/page.tsx, settings/page.tsx, etc.). This dashboard was missed,
// so after the user switches outlets via the sidebar, the Next.js Full
// Route Cache served a stale render keyed to the OLD active_restaurant
// cookie — and the dashboard appeared stuck on the previous outlet
// even though the cookie had been updated. Forcing dynamic re-reads
// cookies on every request, which is what `requireTenantAdmin()` needs.
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const metadata = { title: 'Admin · Dashboard' };

export default async function AdminDashboardPage() {
  const session = await auth();
  const restaurant = await requireTenantAdmin();
  // Guided onboarding: a brand-new restaurant (never opened the setup guide,
  // never taken an order) lands in the wizard; established tenants are left
  // alone. The wizard marks itself "started" on first view, so this only
  // redirects once.
  const [onboarding, anyOrder] = await Promise.all([
    getOnboardingState(restaurant.id),
    prisma.order.findFirst({ where: { branch: { restaurantId: restaurant.id } }, select: { id: true } }),
  ]);
  if (!onboarding.progress.started && !anyOrder && session?.user.role === 'ADMIN') redirect('/admin/onboarding');
  const showChecklist = onboarding.progress.started || !anyOrder;
  const branch = await prisma.branch.findFirst({ where: { restaurantId: restaurant.id }, orderBy: STAFF_BRANCH_ORDER });
  if (!branch) {
    return (
      <>
        {showChecklist && <div className="p-4 pb-0 sm:p-6 sm:pb-0"><SetupChecklist state={onboarding} /></div>}
        <NoBranchNotice />
      </>
    );
  }

  // Group scope: when this restaurant is a parent with rollup enabled, headline
  // metrics span every branch in the group; otherwise every branch of this
  // restaurant (multi-branch tenants used to see only the primary — P1-9).
  const report = await resolveGroupReport(restaurant.id);
  const scopedBranchIds = report.branchIds;

  const [kpi, sales, sellers, peak, mix, ci, latest, recentActivity, breakdown] = await Promise.all([
    report.rollup ? groupKpis(scopedBranchIds) : dashboardKpis(scopedBranchIds),
    report.rollup ? groupSalesSeries(scopedBranchIds, 14) : salesSeries(scopedBranchIds, 14),
    bestSellers(scopedBranchIds, 6),
    peakHours(scopedBranchIds),
    report.rollup ? groupPaymentMixToday(scopedBranchIds) : paymentMixToday(scopedBranchIds),
    customerInsights(scopedBranchIds),
    prisma.order.findMany({ where: { branchId: { in: scopedBranchIds } }, orderBy: { placedAt: 'desc' }, take: 6, include: { customer: { select: { name: true, phone: true } }, phoneOrder: { select: { callerName: true } } } }),
    prisma.auditLog.findMany({
      where: {
        restaurantId: { in: report.rollup ? report.ctx.restaurantIds : [restaurant.id] },
        OR: [
          { action: { startsWith: 'menu.' } },
          { action: { startsWith: 'integration.' } }
        ]
      },
      orderBy: { createdAt: 'desc' },
      take: 5
    }),
    report.rollup ? childBreakdownToday(report.ctx) : Promise.resolve([] as ChildBreakdownRow[]),
  ]);

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="display text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Welcome back, {session?.user.name?.split(' ')[0]}.
            {report.rollup && (
              <span className="ml-1 inline-flex items-center gap-1 text-primary">
                <Network className="size-3.5" /> Showing your group ({report.ctx.restaurants.length} restaurants).
              </span>
            )}
          </p>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <NoDeliveryNotice restaurantId={restaurant.id} />
        <BranchStatusCard restaurantId={restaurant.id} />
        <StaffOrderAlerts />
      </div>

      {showChecklist && <SetupChecklist state={onboarding} />}

      {report.rollupAvailableButOff && (
        <div className="flex items-start gap-2 rounded-lg border border-dashed bg-muted/30 p-3 text-sm text-muted-foreground">
          <Info className="size-4 mt-0.5 shrink-0 text-primary" />
          <span>
            This restaurant heads a group of {report.ctx.restaurants.length} restaurants. You're seeing only its own
            numbers. To see the whole group, ask Flavrly support to turn on group report sharing.
          </span>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-4">
        <Kpi title="Orders today" icon={ScrollText} value={String(kpi.todayOrders)} />
        <Kpi title="Revenue today" icon={Wallet} value={money(kpi.todayRevenue)} />
        <Kpi title="Pending" icon={ScrollText} value={String(kpi.pending)} hint={kpi.pending > 0 ? 'Action required' : 'All caught up'} />
        <Kpi title="Out for delivery" icon={Truck} value={String(kpi.activeDeliveries)} />
      </div>

      {report.rollup && breakdown.length > 0 && (
        <Card><CardContent className="p-5">
          <h3 className="font-semibold mb-3 flex items-center gap-2"><Network className="size-4" /> By restaurant (today)</h3>
          {/* overflow-x-auto so a long restaurant name doesn't push the
              right-aligned Orders/Revenue columns off the phone viewport. */}
          <div className="-mx-2 overflow-x-auto">
          <table className="w-full max-w-full text-sm min-w-[360px]">
            <thead className="text-left text-muted-foreground">
              <tr><th className="py-2">Restaurant</th><th className="text-right">Orders</th><th className="text-right">Revenue</th></tr>
            </thead>
            <tbody>
              {breakdown.map((row) => (
                <tr key={row.restaurantId} className="border-t">
                  <td className="py-2">
                    {row.restaurantName}
                    {row.isParent && <span className="ml-2 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">Parent</span>}
                  </td>
                  <td className="text-right tabular-nums">{row.orders}</td>
                  <td className="text-right tabular-nums font-medium">{money(row.revenue)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t font-semibold">
                <td className="py-2">Group total</td>
                <td className="text-right tabular-nums">{breakdown.reduce((s, r) => s + r.orders, 0)}</td>
                <td className="text-right tabular-nums">{money(breakdown.reduce((s, r) => s + r.revenue, 0))}</td>
              </tr>
            </tfoot>
          </table>
          </div>
        </CardContent></Card>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2"><CardContent className="p-5">
          <h3 className="font-semibold mb-4">Revenue, last 14 days</h3>
          <ChartsClient kind="sales" data={sales as any} />
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <h3 className="font-semibold mb-4">Payment mix (today)</h3>
          <ChartsClient kind="paymix" data={mix as any} />
        </CardContent></Card>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardContent className="p-5">
          <h3 className="font-semibold mb-4">Best sellers (30 days)</h3>
          <ChartsClient kind="sellers" data={sellers as any} />
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <h3 className="font-semibold mb-4">Peak hours</h3>
          <ChartsClient kind="peak" data={peak as any} />
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <h3 className="font-semibold mb-4 flex items-center gap-2"><Users className="size-4" /> Customers</h3>
          <Stat label="Customers" value={String(ci.customers)} />
          <Stat label="Repeat rate" value={`${ci.repeatRate}%`} />
          <Stat label="Avg order value" value={money(ci.avgOrderValue)} />
          <Stat label="Avg orders / customer" value={String(ci.avgOrdersPerCustomer)} />
        </CardContent></Card>
      </div>

      <Card><CardContent className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold flex items-center gap-2"><History className="size-4" /> Recent menu changes</h3>
          <Link className="text-sm text-primary hover:underline flex items-center gap-1" href="/admin/activity">View all <ArrowRight className="size-3" /></Link>
        </div>
        {recentActivity.length === 0 ? (
          <div className="text-sm text-muted-foreground">No recent menu or integration changes.</div>
        ) : (
          <ul className="divide-y text-sm">
            {recentActivity.map((row) => (
              <li key={row.id} className="flex items-center justify-between py-2">
                <span>{activityText(row, 'Your team')}</span>
                <span className="text-muted-foreground">{relativeTimeShort(row.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent></Card>

      <Card><CardContent className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold">Latest orders</h3>
          <Link className="text-sm text-primary hover:underline flex items-center gap-1" href="/admin/orders">All orders <ArrowRight className="size-3" /></Link>
        </div>
        {latest.length === 0 && <p className="text-sm text-muted-foreground">No orders yet.</p>}
        <ul className="divide-y text-sm">
          {latest.map((o) => (
            <li key={o.id} className="flex items-center justify-between py-2">
              <Link href={`/admin/orders/${o.id}`} className="hover:text-primary"><span className="font-medium">{o.code}</span> <TestBadge code={o.code} /> · {STATUS_LABELS[o.status]}</Link>
              <span className="text-muted-foreground">{staffCustomerName(o) ?? o.customer.phone}</span>
              <span className="font-semibold">{money(o.total as any)}</span>
            </li>
          ))}
        </ul>
      </CardContent></Card>
    </div>
  );
}

function Kpi({ title, value, hint, icon: Icon }: { title: string; value: string; hint?: string; icon: any }) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{title}</div>
            <div className="display text-2xl font-semibold mt-1">{value}</div>
            {hint && <div className="text-xs text-muted-foreground mt-1">{hint}</div>}
          </div>
          <div className="size-10 grid place-items-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
function Stat({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between py-1 text-sm"><span className="text-muted-foreground">{label}</span><span className="font-medium">{value}</span></div>;
}

function relativeTimeShort(d: Date): string {
  const sec = Math.max(1, Math.round((Date.now() - d.getTime()) / 1000));
  if (sec < 60) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.round(hr / 24)}d ago`;
}
