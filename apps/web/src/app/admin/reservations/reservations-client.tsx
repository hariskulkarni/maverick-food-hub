'use client';
import { fmtDate } from '@/lib/utils';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from 'sonner';
import { reportApiError } from '@/lib/api-error';
import { CalendarClock, Check, Armchair, IndianRupee, CircleCheck, UserX, X } from 'lucide-react';
import { HelpButton } from '@/components/help/help-button';

type Status = 'PENDING' | 'CONFIRMED' | 'SEATED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';

interface Reservation {
  id: string;
  code: string;
  partySize: number;
  reservedAt: string;
  durationMin: number;
  status: Status;
  depositAmount: number;
  depositPaid: boolean;
  discountPct: number;
  customerNotes: string | null;
  branch: { name: string };
  table: { id: string; name: string; capacity: number } | null;
  customer: { id: string; name: string | null; phone: string | null; email: string | null } | null;
}

const STATUS_BADGE: Record<Status, 'default' | 'success' | 'warning' | 'destructive' | 'muted' | 'secondary'> = {
  PENDING: 'warning',
  CONFIRMED: 'default',
  SEATED: 'secondary',
  COMPLETED: 'success',
  CANCELLED: 'muted',
  NO_SHOW: 'destructive'
};

const FILTERS: Array<{ key: 'ALL' | Status; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'PENDING', label: 'Pending' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'SEATED', label: 'Seated' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'CANCELLED', label: 'Cancelled' },
  { key: 'NO_SHOW', label: 'No-show' }
];

export function ReservationsClient({
  dineInEnabled, showBranch, upcoming, past
}: { dineInEnabled: boolean; showBranch: boolean; upcoming: Reservation[]; past: Reservation[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState<'ALL' | Status>('ALL');
  const [showPast, setShowPast] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const shown = showPast ? past : upcoming;
  const rows = filter === 'ALL' ? shown : shown.filter((r) => r.status === filter);

  async function act(r: Reservation, action: 'confirm' | 'deposit' | 'seat' | 'complete' | 'noshow' | 'cancel') {
    let reason: string | undefined;
    if (action === 'cancel') {
      const deposit = r.depositPaid && r.depositAmount > 0
        ? `\n\nThis guest paid a ₹${r.depositAmount} deposit. Flavrly does not send it back: return it to the guest yourself.`
        : '';
      const typed = window.prompt(`Cancel reservation ${r.code}? Press OK to cancel it.${deposit}\n\nReason (optional):`);
      if (typed === null) return; // closed the box: keep the reservation
      reason = typed.trim() || undefined;
    }
    if (action === 'deposit' && !window.confirm(`Have you received the ₹${r.depositAmount} deposit for ${r.code}? Take it off the guest's dine-in bill when they pay.`)) return;
    setBusyId(r.id);
    try {
      const res = await fetch(`/api/admin/reservations/${r.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason })
      });
      if (!res.ok) { await reportApiError(res, 'Action failed'); return; }
      toast.success('Reservation updated');
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <header className="flex items-center gap-3">
        <div className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
          <CalendarClock className="size-5" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="display text-2xl font-semibold">Reservations</h1>
            <HelpButton appArea="admin.reservations" />
          </div>
          <p className="text-sm text-muted-foreground">Dine-in bookings of all your branches.</p>
        </div>
      </header>

      {!dineInEnabled && (
        <div className="rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
          Dine-in reservations are turned off. Enable them in <span className="font-medium">Settings → Order flow</span>.
        </div>
      )}

      <div className="flex gap-2">
        <Button size="sm" variant={showPast ? 'outline' : 'default'} aria-pressed={!showPast} onClick={() => setShowPast(false)}>Today and later</Button>
        <Button size="sm" variant={showPast ? 'default' : 'outline'} aria-pressed={showPast} onClick={() => setShowPast(true)}>Earlier bookings</Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((ff) => (
          <Button
            key={ff.key}
            size="sm"
            variant={filter === ff.key ? 'default' : 'ghost'}
            onClick={() => setFilter(ff.key)}
          >
            {ff.label}
          </Button>
        ))}
      </div>

      {rows.length === 0 ? (
        <Card><CardContent className="p-0">
          <EmptyState icon={CalendarClock} title="No reservations" description="Bookings will appear here as customers reserve tables." />
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <Card key={r.id}>
              <CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-medium">{r.code}</span>
                    <Badge variant={STATUS_BADGE[r.status]}>{r.status.replace('_', '-').toLowerCase()}</Badge>
                    {r.depositPaid && <Badge variant="success">deposit paid</Badge>}
                    {showBranch && <Badge variant="muted" translate="no">{r.branch.name}</Badge>}
                  </div>
                  <div className="text-sm">
                    {r.customer?.name ?? 'Guest'}
                    {r.customer?.phone && <span className="text-muted-foreground"> · {r.customer.phone}</span>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {fmt(r.reservedAt)} · party of {r.partySize} · {r.table ? `table ${r.table.name}` : 'no table'} · {r.durationMin} min
                    {r.depositAmount > 0 && ` · ₹${r.depositAmount} deposit`}
                    {r.discountPct > 0 && ` · ${r.discountPct}% off the bill`}
                  </div>
                  {r.customerNotes && <div className="text-xs italic text-muted-foreground">“{r.customerNotes}”</div>}
                </div>
                <div className="flex flex-wrap gap-1">
                  {(r.status === 'PENDING') && (
                    <Action onClick={() => act(r, 'confirm')} busy={busyId === r.id} icon={Check}>Confirm</Action>
                  )}
                  {!r.depositPaid && r.depositAmount > 0 && ['PENDING', 'CONFIRMED', 'SEATED'].includes(r.status) && (
                    <Action onClick={() => act(r, 'deposit')} busy={busyId === r.id} icon={IndianRupee}>Deposit received</Action>
                  )}
                  {(r.status === 'PENDING' || r.status === 'CONFIRMED') && (
                    <Action onClick={() => act(r, 'seat')} busy={busyId === r.id} icon={Armchair}>Seat</Action>
                  )}
                  {r.status === 'SEATED' && (
                    <Action onClick={() => act(r, 'complete')} busy={busyId === r.id} icon={CircleCheck}>Complete</Action>
                  )}
                  {(r.status === 'PENDING' || r.status === 'CONFIRMED') && (
                    <Action onClick={() => act(r, 'noshow')} busy={busyId === r.id} icon={UserX}>No-show</Action>
                  )}
                  {r.status !== 'COMPLETED' && r.status !== 'CANCELLED' && r.status !== 'NO_SHOW' && (
                    <Action onClick={() => act(r, 'cancel')} busy={busyId === r.id} icon={X} danger>Cancel booking</Action>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function Action({
  onClick, busy, icon: Icon, danger, children
}: { onClick: () => void; busy: boolean; icon: any; danger?: boolean; children: React.ReactNode }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick} disabled={busy} className={danger ? 'text-destructive' : ''}>
      <Icon className="size-4" /> {children}
    </Button>
  );
}

function fmt(iso: string) {
  return fmtDate(iso, {
    weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'
  });
}
