import { prisma } from '@/server/db';
import { requireCapability } from '@/server/tenancy';
import { decryptField } from '@/server/crypto';
import { Card, CardContent } from '@/components/ui/card';
import { money } from '@/lib/utils';
import { Clock, CheckCircle2, XCircle } from 'lucide-react';
import { payoutIsLate } from '@/lib/rider-payout-due';
import { UNDECIDED_FAILED_TRIP } from '@/server/rider-trip-pay';
import { FailedTrips } from './failed-trips';
import { RiderPayoutsClient } from './rider-payouts-client';

export const metadata = { title: 'Platform · Rider payouts' };
export const dynamic = 'force-dynamic';

const REASON: Record<string, string> = {
  CUSTOMER_CHANGED_MIND: 'Customer refused the order',
  CUSTOMER_WRONG_ADDRESS: 'Wrong address',
  CUSTOMER_UNREACHABLE: 'Customer could not be reached',
  RIDER_VEHICLE_ISSUE: 'Problem with the rider’s vehicle',
  RIDER_PERSONAL_EMERGENCY: 'Rider had an emergency',
  OTHER: 'Other reason'
};

export default async function RiderPayoutsPage() {
  await requireCapability('finance:read');
  const [payouts, requestedAgg, paidAgg, failedCount, failedTrips] = await Promise.all([
    prisma.riderPayout.findMany({
      orderBy: [{ status: 'asc' }, { requestedAt: 'desc' }], // open requests first, so a late one is always in the list
      take: 500,
      include: { rider: { include: { user: { select: { name: true, phone: true } } } } }
    }),
    prisma.riderPayout.aggregate({ where: { status: 'REQUESTED' }, _sum: { amount: true }, _count: true }),
    prisma.riderPayout.aggregate({ where: { status: 'PAID' }, _sum: { amount: true } }),
    prisma.riderPayout.count({ where: { status: 'FAILED' } }),
    prisma.riderAssignment.findMany({
      where: UNDECIDED_FAILED_TRIP,
      orderBy: { assignedAt: 'asc' },
      take: 100,
      select: {
        id: true, earningsAmt: true, tipAmt: true,
        rider: { select: { user: { select: { name: true, phone: true } } } },
        order: { select: { code: true, cancelReason: true, cancellationReason: true } }
      }
    })
  ]);

  const rows = payouts.map((p) => ({
    id: p.id,
    riderId: p.riderId,
    amount: Number(p.amount),
    status: p.status,
    method: p.method,
    upiId: decryptField(p.upiId),
    reference: p.reference,
    note: p.note,
    requestedAt: p.requestedAt.toISOString(),
    processedAt: p.processedAt ? p.processedAt.toISOString() : null,
    late: (p.status === 'REQUESTED' || p.status === 'PROCESSING') && payoutIsLate(p.requestedAt),
    rider: { name: p.rider.user.name, phone: p.rider.user.phone }
  }));

  const kpi = {
    requested: Number(requestedAgg._sum.amount ?? 0),
    requestedCount: requestedAgg._count,
    paid: Number(paidAgg._sum.amount ?? 0),
    failed: failedCount
  };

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

      <FailedTrips
        trips={failedTrips.map((t) => ({
          id: t.id,
          code: t.order.code,
          rider: t.rider.user.name ?? t.rider.user.phone ?? '—',
          amount: Number(t.earningsAmt) - Number(t.tipAmt),
          why: [...new Set([t.order.cancellationReason && (REASON[t.order.cancellationReason] ?? t.order.cancellationReason), t.order.cancelReason !== t.order.cancellationReason && t.order.cancelReason])].filter(Boolean).join(' · ')
        }))}
      />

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
